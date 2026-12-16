// One conversation's journal (ASSISTANT.md, Records and The journal): it follows the live events the
// conversation applies and hands the session's meta and timeline to a JournalSink, agent-neutral.
// lightcode names the session itself when it starts, so its events are written from the first one;
// the agent's own id is a field of the meta, filled when the agent names it. A resumed session's
// history is read through the same path and produces nothing.
import { listOf, recordOf, str } from "@lightstart/lib/json.ts";
import { trail } from "@lightstart/lib/log.ts";
import { CommitSource, NoCommitSource } from "./commits.ts";
import type { Conversation } from "./conversation.ts";
import type { ChatModel, Item } from "./model.ts";
import { AGENT, EDIT, READ, RUN, SEARCH, TOOL } from "./model.ts";
import { StatusInfo } from "./status-info.ts";
import { Transcript } from "./transcript.ts";
import {
  AtEvent,
  BlockEvent,
  CallFacts,
  CancelRequestEvent,
  CompactEvent,
  ConversationEvent,
  EditedEvent,
  EndEvent,
  FactsEvent,
  InfoEvent,
  LimitEvent,
  ProcessEvent,
  RequestEvent,
  ResultEvent,
  SessionEvent,
  TaskEvent,
  TaskUpdateEvent,
  TurnEvent,
} from "./event-types.ts";
import {
  ACCESS_ANSWER,
  ACCESS_REQUEST,
  COMMIT,
  COMPACT,
  FAILED,
  FILES,
  FOLDER_ADD,
  IDLE,
  JournalSink,
  LIMIT,
  LIMITED,
  MESSAGE_IN,
  NOTE,
  PROCESS,
  REQUEST_ANSWER,
  REQUEST_OPEN,
  SessionRecordMeta,
  STOPPED,
  SUBAGENT_END,
  SUBAGENT_RUN,
  SUBAGENT_START,
  SUMMARY,
  TODOS,
  TURN_END,
  TURN_START,
  WAITING,
  WORKING,
  newSessionId,
} from "./journal-types.ts";

/** A message sent, waiting for the turn it opens (its sender travels with it). */
class Sender {
  from: string;
  text: string;

  constructor(from: string, text: string) {
    this.from = from;
    this.text = text;
  }
}

/** A request open in the model, as the journal first saw it. */
class OpenRequest {
  kind: string;
  name: string;
  at: number;

  constructor(kind: string, name: string, at: number) {
    this.kind = kind;
    this.name = name;
    this.at = at;
  }
}

/** The status totals when a turn started, to take the turn's own share of them at its end. */
class TurnTotals {
  totalInput = 0;
  totalOutput = 0;
  cacheRead = 0;
  cacheWrite = 0;
  thinking = 0;
  costUsd = 0;
  linesAdded = 0;
  linesRemoved = 0;

  take(info: StatusInfo): void {
    this.totalInput = info.totalInput;
    this.totalOutput = info.totalOutput;
    this.cacheRead = info.cacheRead;
    this.cacheWrite = info.cacheWrite;
    this.thinking = info.thinking;
    this.costUsd = info.costUsd;
    this.linesAdded = info.linesAdded;
    this.linesRemoved = info.linesRemoved;
  }
}

/** A turn that ended, finalized once the batch's status events have been applied. */
class PendingEnd {
  event: EndEvent;
  at: number;

  constructor(event: EndEvent, at: number) {
    this.event = event;
    this.at = at;
  }
}

/** What a rate limit said. */
class LimitInfo {
  resetsAt: number;
  text: string;

  constructor(resetsAt: number, text: string) {
    this.resetsAt = resetsAt;
    this.text = text;
  }
}

/** What a turn's summary is drawn from: its prompt, the end event's text, the files it changed and the notes taken in it. */
export class TurnDigest {
  prompt = "";
  reply = "";
  files: string[] = [];
  notes: string[] = [];
}

/** The turns a session summary is drawn from, kept bounded; the oldest drop first. */
const DIGESTS_KEPT = 8;
const DIGEST_NOTE_MAX = 8;

/** The first line of `text`. */
const firstLine = (text: string): string => {
  const at = text.indexOf("\n");
  return (at < 0 ? text : text.slice(0, at)).trim();
};

/** `path` relative to `folder` when it is inside it. */
const relativeTo = (folder: string, path: string): string => {
  const f = folder.endsWith("/") ? folder.slice(0, folder.length - 1) : folder;
  if (f.length > 0 && path === f) return "";
  if (f.length > 0 && path.startsWith(f + "/")) return path.slice(f.length + 1);
  return path;
};

const delta = (now: number, then: number): number => (now > then ? now - then : 0);

/** The category a turn's tool call counts under: the six the journal keeps, anything else other. */
const toolKey = (category: string): string => {
  if (category === READ) return "read";
  if (category === EDIT) return "edit";
  if (category === RUN) return "run";
  if (category === SEARCH) return "search";
  if (category === AGENT) return "agent";
  return "other";
};


/** A Task subagent run as `subagent.run` records it (journal-types.ts): one process of its own. */
export class SubagentRunReport {
  id = "";
  agent = "";
  model = "";
  description = "";
  ms = 0;
  costUsd = 0;
  tokensIn = 0;
  tokensOut = 0;
  cacheRead = 0;
  cacheWrite = 0;
  outcome = "";
}

export class Journal {
  readonly sink: JournalSink;
  readonly meta = new SessionRecordMeta();
  /** The conversation's own events, whole, as transcript.jsonl keeps them. */
  readonly transcript: Transcript;
  private readonly conversation: Conversation;
  /** Whether a session has begun (an event, a name or a resume): its meta is written only then. */
  private begun = false;
  /** Reading a resumed session's history: its events are applied but not recorded. */
  private history = false;
  private totals = new TurnTotals();
  private end: PendingEnd | null = null;
  /** Messages sent and not yet matched to the turn they opened. */
  private senders: Sender[] = [];
  private files: string[] = [];
  private calls: string[] = [];
  /** Each call's category, from the block that opened it (its adapter's facts); the turn's tools are counted from these. */
  private callCategories = new Map<string, string>();
  /** Where commit events come from; no commits unless the app gives a source. */
  commits: CommitSource = new NoCommitSource();
  /** HEAD when the session's first turn started, and whether that was read; commits it gained are written per turn end. */
  private head = "";
  private headKnown = false;
  private requests = new Map<string, OpenRequest>();
  private todosText = "";
  private tasksEnded = new Map<string, boolean>();
  /** The tool calls whose result was an error this turn, once each. */
  private failed = new Set<string>();
  /** Whether the agent's process runs, and why it last stopped, for the `process` events. */
  private processRunning = false;
  private lastStopWhy = "";
  private pendingStopWhy = "";
  private limit: LimitInfo | null = null;
  private interrupted = false;
  /** The state without a request waiting on top of it. */
  private base = IDLE;
  private info: StatusInfo | null = null;
  private model: ChatModel | null = null;
  /** How summaries are asked for: "session" (the default), "turn", "both" or "off" (config.json's "summaries"). */
  summaries = "session";
  /** Ask for a turn summary when a turn ends (only when `summaries` includes turns). */
  onTurnSummary: ((digest: TurnDigest) => void) | null = null;
  /** Ask for a session summary when it is idle (only when `summaries` includes the session). */
  onSessionSummary: ((title: string, previous: string, turns: TurnDigest[]) => void) | null = null;
  /** The recent turns, oldest first, and the turn the journal is watching now. */
  readonly recent: TurnDigest[] = [];
  private currentTurn: TurnDigest | null = null;
  /** The idle delay and the least gap between session summaries, in ms; a test moves them. */
  summaryIdleMs = 30000;
  summaryEveryMs = 600000;
  /** When the last turn ended, when the last session summary was written, and the turn count then; a test moves them. */
  lastTurnEndAt = 0;
  lastSummaryAt = 0;
  lastSummaryTurns = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(sink: JournalSink, conversation: Conversation, agent: string, project: string, folders: string[], task = "") {
    this.sink = sink;
    this.conversation = conversation;
    this.transcript = new Transcript(sink, agent);
    this.meta.id = newSessionId();
    this.transcript.setSession(this.meta.id);
    this.meta.agent = agent;
    this.meta.project = project;
    this.meta.task = task;
    this.meta.folder = conversation.folder;
    for (const f of folders) this.meta.folders.push(f);
    this.meta.state = IDLE;
    const now = Date.now();
    this.meta.startedMs = now;
    this.meta.updatedMs = now;
    this.meta.pid = process.pid;
    conversation.journal = this;
  }

  /** The agent the conversation now talks to (/agent): the next session id is its own. */
  useAgent(agent: string): void {
    if (this.meta.agent === agent) return;
    this.startSession();
    this.meta.agent = agent;
    this.transcript.setAgent(agent);
  }

  /**
   * This lightcode session continues with `agent` (/handoff): the outgoing agent session joins
   * `held`, the lightcode id, its totals, its summary and its transcript file stay, and the next
   * agent starts an agent session of its own.
   */
  handOver(agent: string): void {
    this.transcript.reset();
    this.meta.handOver(Date.now());
    this.meta.agent = agent;
    this.transcript.setAgent(agent);
    this.writeMeta();
  }

  /**
   * One batch of raw events from the agent's plugin, as it sent them, written to the session's
   * transcript beside the journal's own timeline. A resumed session's history is not written again.
   */
  recordTranscript(events: unknown): void {
    if (this.history) return;
    // A Claude Code batch opens its turn on its first block, taking the message the user queued:
    // the turn event the agent never sends is written first, so a replay keeps the prompt.
    const model = this.conversation.model;
    if (model.current === null && model.pending.length > 0 && this.opensTurn(events)) {
      const pending = model.pending[0];
      this.transcript.observe([{ type: "turn", text: pending.text, images: pending.images }]);
    }
    this.transcript.observe(events);
  }

  /** Whether `events` opens a turn from the model's pending message instead of naming one itself. */
  private opensTurn(events: unknown): boolean {
    let block = false;
    for (const e of listOf(events)) {
      const r = recordOf(e);
      if (r === null) continue;
      const type = str(r["type"]);
      if (type === "turn" || type === "take" || type === "ensureTurn") return false;
      if (type === "block" && str(r["parent"]).length === 0) block = true;
    }
    return block;
  }

  /** A new session (a reset, or a resume before its record is adopted): a fresh lightcode id, its totals start over. */
  startSession(write = false): void {
    this.processStop("reset");
    this.transcript.reset();
    this.meta.id = newSessionId();
    this.meta.agentSession = "";
    this.transcript.setSession(this.meta.id);
    this.meta.turns = 0;
    this.meta.costUsd = 0;
    this.meta.tokensIn = 0;
    this.meta.tokensOut = 0;
    this.meta.cacheRead = 0;
    this.meta.cacheWrite = 0;
    this.meta.thinking = 0;
    this.meta.outcome = "";
    this.meta.reason = "";
    this.meta.startedMs = Date.now();
    this.begun = false;
    this.history = false;
    this.totals = new TurnTotals();
    this.end = null;
    this.senders = [];
    this.files = [];
    this.calls = [];
    this.callCategories.clear();
    this.head = "";
    this.headKnown = false;
    this.requests.clear();
    this.todosText = "";
    this.tasksEnded.clear();
    this.failed.clear();
    this.pendingStopWhy = "";
    this.limit = null;
    this.interrupted = false;
    this.base = IDLE;
    this.meta.state = IDLE;
    this.recent.length = 0;
    this.currentTurn = null;
    this.lastTurnEndAt = 0;
    this.lastSummaryAt = 0;
    this.lastSummaryTurns = 0;
    this.meta.summary = "";
    this.clearIdleSummary();
    if (write) {
      this.begun = true;
      this.writeMeta();
    }
  }

  /**
   * Continue the lightcode session `id` (existing, or the fresh one `startSession` just made) as the
   * agent's session `agentSession`: its transcript goes on in the same folder and the totals it had
   * are kept.
   */
  continueSession(id: string, agentSession: string, costUsd: number, thinking: number): void {
    this.meta.id = id;
    this.meta.agentSession = agentSession;
    this.meta.costUsd = costUsd;
    this.meta.thinking = thinking;
    this.transcript.setSession(id);
    this.begun = true;
    this.writeMeta();
  }

  /** The session's folders are these now (a new session, or one resumed from its record). */
  setFolders(folders: string[]): void {
    this.meta.folders = [];
    for (const f of folders) this.meta.folders.push(f);
    if (this.begun) this.writeMeta();
  }

  /** The session gained folder `path` (api.folders.add): recorded now, and in its meta. */
  addFolder(path: string): void {
    if (this.meta.folders.includes(path)) return;
    this.meta.folders.push(path);
    this.emit(FOLDER_ADD, Date.now(), { path: path, mode: "write" });
    // The agent restarts at the turn's end to take the new folder: its stop says why.
    this.pendingStopWhy = "restart";
    this.writeMeta();
  }

  /** The conversation is about to read a session's history: apply it, record nothing. */
  beginHistory(): void {
    this.history = true;
  }

  /** The history read ended without a session event. */
  endHistory(): void {
    this.history = false;
  }

  /** The user sent `text` (or another sender when `from` names one). */
  sent(from: string, text: string): void {
    // A message sent is live: a resume whose agent never said its history ended stops muting here.
    this.history = false;
    const who = from.length === 0 ? "user" : from;
    this.senders.push(new Sender(who, text));
    if (who !== "user") this.emit(MESSAGE_IN, Date.now(), { from: who, text: text });
  }

  /** Request `id` was answered by the user (or went away before they answered). */
  answered(id: string, state: string): void {
    const request = this.requests.get(id);
    if (request === undefined) return;
    this.requests.delete(id);
    const now = Date.now();
    this.emit(REQUEST_ANSWER, now, {
      id: id,
      kind: request.kind,
      waitedMs: Math.max(0, now - request.at),
      by: "user",
      outcome: state === "cancelled" ? "cancelled" : "answered",
    });
    this.syncState();
    this.writeMeta();
  }

  /** An access request was answered: `by` is "user" or "assistant" (journal-types.ts, access.answer). */
  accessAnswered(id: string, granted: boolean, by: string): void {
    const request = this.requests.get(id);
    if (request === undefined) return;
    this.requests.delete(id);
    this.emit(ACCESS_ANSWER, Date.now(), { id: id, granted: granted, by: by });
    this.syncState();
    this.writeMeta();
  }

  /** One of lightcode's own tools put `item` to the user. */
  requestOpened(item: Item): void {
    if (item.category === "access") {
      const now = Date.now();
      if (item.requestId.length === 0 || this.requests.has(item.requestId)) return;
      this.requests.set(item.requestId, new OpenRequest(item.category, item.name, now));
      const input = recordOf(item.input);
      this.emit(ACCESS_REQUEST, now, {
        id: item.requestId,
        path: input !== null ? str(input["path"]) : "",
        mode: "write",
        reason: input !== null ? str(input["reason"]) : "",
      });
      this.syncState();
      this.writeMeta();
      return;
    }
    const summary = item.summary.length > 0 ? item.summary : item.questions.length > 0 ? item.questions[0].question : item.text;
    this.openRequest(item.requestId, item.category, item.name, firstLine(summary), Date.now());
  }

  /** A note worth keeping about the session (journal-types.ts, note): `tag` says what kind, `by` who wrote it ("agent" or "user"). */
  note(tag: string, text: string, by: string): void {
    this.emit(NOTE, Date.now(), { tag: tag, text: text, by: by });
    const turn = this.currentTurn;
    if (turn !== null && by === "agent" && turn.notes.length < DIGEST_NOTE_MAX) turn.notes.push(text);
  }

  /** A summary of a turn or of the session (journal-types.ts, summary); a session's becomes the meta's summary. */
  summary(scope: string, text: string): void {
    const clean = text.trim();
    if ((scope !== "turn" && scope !== "session") || clean.length === 0) return;
    const now = Date.now();
    this.emit(SUMMARY, now, { scope: scope, text: clean });
    if (scope !== "session") return;
    this.meta.summary = clean;
    this.lastSummaryAt = now;
    this.lastSummaryTurns = this.meta.turns;
    this.writeMeta();
  }

  /** The user asked the agent to stop the turn. */
  interruptedTurn(): void {
    this.interrupted = true;
  }

  /** The agent's process is running: `process` start with why "new", "resume" or "restart" as the session stands. */
  processStart(): void {
    if (this.processRunning) return;
    this.processRunning = true;
    const why = this.lastStopWhy === "restart" ? "restart" : this.conversation.resumeId.length > 0 && this.meta.agentSession === this.conversation.resumeId ? "resume" : "new";
    this.lastStopWhy = "";
    this.emit(PROCESS, Date.now(), { phase: "start", why: why, pid: process.pid });
  }

  /** The agent's process stopped, for `why` (quit, crash, restart, reset, exit <code>). */
  processStop(why: string): void {
    if (!this.processRunning) return;
    this.processRunning = false;
    this.lastStopWhy = why;
    this.pendingStopWhy = "";
    this.emit(PROCESS, Date.now(), { phase: "stop", why: why, pid: process.pid });
  }

  /** The process crashed: a stop "crash" written before it dies, when its journal is known yet. */
  crashStop(): void {
    this.processStop("crash");
  }

  /** A Task subagent run ended: its event, and its cost and tokens in the meta's subagent totals. */
  subagentRun(run: SubagentRunReport): void {
    this.emit(SUBAGENT_RUN, Date.now(), {
      id: run.id,
      agent: run.agent,
      model: run.model,
      description: run.description,
      ms: run.ms,
      costUsd: run.costUsd,
      tokensIn: run.tokensIn,
      tokensOut: run.tokensOut,
      cacheRead: run.cacheRead,
      cacheWrite: run.cacheWrite,
      outcome: run.outcome,
    });
    this.meta.subagentCostUsd += run.costUsd;
    this.meta.subagentTokens += run.tokensIn + run.tokensOut;
    this.writeMeta();
  }

  /** A device call the user allowed: its kind (journal-types.ts, device.run and its kin) and fields. */
  device(kind: string, fields: unknown): void {
    this.emit(kind, Date.now(), fields);
  }

  /** The conversation stopped: the process ends. */
  stopped(): void {
    this.processStop("quit");
    this.clearIdleSummary();
    this.base = STOPPED;
    this.syncState();
    this.writeMeta();
  }

  /**
   * One event the conversation applied, live or replayed. The model's clock has the event's time
   * (`applyEvents` sets it, and an `at` event moves it to a transcript's own).
   */
  observe(model: ChatModel, info: StatusInfo, event: ConversationEvent): void {
    this.info = info;
    this.model = model;
    if (info.transcriptPath.length > 0) this.meta.transcript = info.transcriptPath;
    if (event instanceof AtEvent) return;
    if (event instanceof SessionEvent) {
      this.session(event);
      return;
    }
    if (this.history) return;
    if (event instanceof InfoEvent) {
      const fields = event.fields;
      if (fields !== null && fields.sessionId !== null && fields.sessionId.length > 0) this.nameSession(fields.sessionId);
      return;
    }
    if (event instanceof ProcessEvent) {
      if (event.state === "running") this.processStart();
      else this.processStop(this.pendingStopWhy.length > 0 ? this.pendingStopWhy : "exit 0");
      return;
    }
    if (event instanceof CompactEvent) {
      this.emit(COMPACT, model.now, { context: event.context, contextSize: event.contextSize > 0 ? event.contextSize : info.contextSize, auto: event.auto });
      return;
    }
    if (event instanceof LimitEvent) {
      this.rateLimit(event, model.now);
      return;
    }
    if (event instanceof TurnEvent) {
      this.finishEnd();
      this.turn(event, model.now, info);
      return;
    }
    if (event instanceof EndEvent) {
      this.end = new PendingEnd(event, model.now);
      return;
    }
    if (event instanceof RequestEvent) {
      const question = event.request.questions.length > 0 ? event.request.questions[0].question : "";
      const summary = question.length > 0 ? question : firstLine(event.request.plan);
      this.openRequest(event.id, event.request.category, event.request.name, summary, model.now);
      return;
    }
    if (event instanceof CancelRequestEvent) {
      this.cancelRequest(event, model.now);
      return;
    }
    if (event instanceof ResultEvent) {
      if (event.error && event.id.length > 0 && this.calls.includes(event.id)) this.failed.add(event.id);
      return;
    }
    if (event instanceof BlockEvent) {
      if (event.kind === "tool") {
        const id = event.id.length > 0 ? event.id : event.key;
        if (id.length > 0 && !this.calls.includes(id)) {
          this.calls.push(id);
          this.callCategories.set(id, event.facts.category !== null ? event.facts.category : "");
        }
      }
      this.facts(event.facts, model.now);
      return;
    }
    if (event instanceof FactsEvent) {
      this.facts(event.facts, model.now);
      return;
    }
    if (event instanceof EditedEvent) {
      this.addFile(event.path);
      return;
    }
    if (event instanceof TaskEvent) {
      this.emit(SUBAGENT_START, model.now, { id: event.id, agentType: event.agentType, description: event.description, background: event.background });
      return;
    }
    if (event instanceof TaskUpdateEvent) {
      const status = event.status;
      if ((status === "done" || status === "failed" || status === "stopped") && !this.tasksEnded.has(event.id)) {
        this.tasksEnded.set(event.id, true);
        this.emit(SUBAGENT_END, model.now, { id: event.id, status: status, summary: event.summary !== null ? event.summary : "" });
      }
      return;
    }
  }

  /** The batch of events applied: a turn that ended there is written once the status has all of it. */
  endBatch(): void {
    this.finishEnd();
  }

  private session(event: SessionEvent): void {
    this.history = false;
    if (event.id.length > 0) this.nameSession(event.id);
  }

  /** The agent named its session: its id becomes the meta's `agentSession`, the lightcode id stays. */
  private nameSession(id: string): void {
    if (this.meta.agentSession === id) return;
    this.meta.agentSession = id;
    this.begun = true;
    this.writeMeta();
  }

  private openRequest(id: string, kind: string, name: string, summary: string, at: number): void {
    if (id.length === 0 || this.requests.has(id)) return;
    this.requests.set(id, new OpenRequest(kind, name, at));
    this.emit(REQUEST_OPEN, at, { id: id, kind: kind, name: name, summary: summary });
    this.syncState();
    this.writeMeta();
  }

  private cancelRequest(event: CancelRequestEvent, at: number): void {
    const request = this.requests.get(event.id);
    if (request === undefined) return;
    this.requests.delete(event.id);
    this.emit(REQUEST_ANSWER, at, {
      id: event.id,
      kind: request.kind,
      waitedMs: Math.max(0, at - request.at),
      by: "agent",
      outcome: event.state === "answered" ? "answered" : "cancelled",
    });
    this.syncState();
    this.writeMeta();
  }

  private rateLimit(event: LimitEvent, at: number): void {
    this.limit = new LimitInfo(event.resetsAt, event.text);
    this.emit(LIMIT, at, { resetsAt: event.resetsAt, text: event.text });
    this.base = LIMITED;
    this.syncState();
    this.writeMeta();
  }

  private turn(event: TurnEvent, at: number, info: StatusInfo): void {
    this.totals = new TurnTotals();
    this.totals.take(info);
    this.files = [];
    this.calls = [];
    this.callCategories.clear();
    this.failed.clear();
    this.pendingStopWhy = "";
    this.limit = null;
    this.interrupted = false;
    // The first look at HEAD is the session's baseline: the commits it gains after it are the session's.
    if (!this.headKnown) {
      this.head = this.commits.head(this.meta.folder);
      this.headKnown = true;
    }
    const digest = new TurnDigest();
    digest.prompt = event.text;
    this.currentTurn = digest;
    const sender = this.senderOf(event);
    const from = sender !== null ? sender.from : event.prompt ? "user" : "agent";
    this.emit(TURN_START, at, { from: from, text: event.text.slice(0, 500) });
    this.base = WORKING;
    this.syncState();
    this.writeMeta();
  }

  /** The sender of the message `event` opened the turn for, taken off the list; null for a turn the agent started. */
  private senderOf(event: TurnEvent): Sender | null {
    for (let i = 0; i < this.senders.length; i++) if (this.senders[i].text === event.text) return this.senders.splice(i, 1)[0];
    for (let i = 0; i < this.senders.length; i++) {
      const text = this.senders[i].text;
      if (text.length > 0 && event.text.includes(text)) return this.senders.splice(i, 1)[0];
    }
    if (event.prompt && this.senders.length > 0) return this.senders.shift() ?? null;
    return null;
  }

  private finishEnd(): void {
    const pending = this.end;
    if (pending === null) return;
    this.end = null;
    const event = pending.event;
    const info = this.info !== null ? this.info : new StatusInfo();
    const base = this.totals;
    const tokensIn = delta(info.totalInput, base.totalInput) - delta(info.cacheRead, base.cacheRead) - delta(info.cacheWrite, base.cacheWrite);
    const took: number[] = [
      tokensIn >= 0 ? tokensIn : 0,
      delta(info.totalOutput, base.totalOutput),
      delta(info.cacheRead, base.cacheRead),
      delta(info.cacheWrite, base.cacheWrite),
      delta(info.thinking, base.thinking),
    ];
    // The turn's own cost: the agent's word for it, else the status cost's change over the turn
    // (an ACP agent's usage updates); an end event's costUsd is the process's running total.
    const cost = event.turnCostUsd >= 0 ? event.turnCostUsd : delta(info.costUsd, base.costUsd);
    // The lines the turn's edits changed: the status's change over the turn, or, for an agent that
    // never reports them (ACP, the light agent), the +/- lines of the turn's edit calls' patches.
    let added = delta(info.linesAdded, base.linesAdded);
    let removed = delta(info.linesRemoved, base.linesRemoved);
    if (added === 0 && removed === 0) {
      const patch = this.patchLines();
      added = patch[0];
      removed = patch[1];
    }
    let read = 0;
    let edit = 0;
    let run = 0;
    let search = 0;
    let agent = 0;
    let other = 0;
    for (const id of this.calls) {
      const key = toolKey(this.callCategories.get(id) ?? "");
      if (key === "read") read++;
      else if (key === "edit") edit++;
      else if (key === "run") run++;
      else if (key === "search") search++;
      else if (key === "agent") agent++;
      else other++;
    }
    const tools: unknown = { read: read, edit: edit, run: run, search: search, agent: agent, other: other };
    const reason = event.reason;
    const interrupted = this.interrupted || reason === "aborted_streaming" || reason === "aborted_tools" || reason === "cancelled";
    const outcome = this.limit !== null ? "limit" : interrupted ? "interrupted" : event.error ? "error" : "ok";
    const why = this.limit !== null ? this.limit.text : outcome === "ok" ? "" : reason;
    // A request left open when the turn closed was withdrawn with it (the model cancelled it too).
    const model = this.model;
    if (model !== null) {
      const open: string[] = [];
      for (const item of model.openRequests()) open.push(item.requestId);
      for (const id of Array.from(this.requests.keys())) {
        if (open.includes(id)) continue;
        const request = this.requests.get(id);
        this.requests.delete(id);
        if (request === undefined) continue;
        this.emit(REQUEST_ANSWER, pending.at, { id: id, kind: request.kind, waitedMs: Math.max(0, pending.at - request.at), by: "agent", outcome: "cancelled" });
      }
    }
    this.emit(TURN_END, pending.at, {
      ms: event.durationMs,
      costUsd: cost,
      tokensIn: took[0],
      tokensOut: took[1],
      cacheRead: took[2],
      cacheWrite: took[3],
      thinking: took[4],
      outcome: outcome,
      reason: why,
      calls: this.calls.length,
      tools: tools,
      added: added,
      removed: removed,
      context: info.contextUsed,
      contextSize: info.contextSize,
      model: model !== null && model.model.length > 0 ? model.model : this.meta.model,
      agent: this.meta.agent,
      failedCalls: this.failed.size,
    });
    this.meta.turns++;
    this.meta.costUsd += cost;
    this.meta.tokensIn += took[0];
    this.meta.tokensOut += took[1];
    this.meta.cacheRead += took[2];
    this.meta.cacheWrite += took[3];
    this.meta.thinking += took[4];
    // A turn that ends without a new turn.start (a result repeated) measures from here next time.
    this.totals = new TurnTotals();
    this.totals.take(info);
    this.meta.outcome = outcome;
    this.meta.reason = why;
    this.base = outcome === "limit" ? LIMITED : outcome === "error" ? FAILED : IDLE;
    this.lastTurnEndAt = pending.at;
    const paths: unknown[] = [];
    for (const path of this.files) paths.push(path);
    this.emit(FILES, pending.at, { paths: paths });
    this.writeCommits(pending.at);
    const digest = this.currentTurn;
    if (digest !== null) {
      digest.reply = event.text;
      for (const path of this.files) digest.files.push(path);
      this.currentTurn = null;
      this.recent.push(digest);
      while (this.recent.length > DIGESTS_KEPT) this.recent.shift();
    }
    this.files = [];
    this.failed.clear();
    this.limit = null;
    this.interrupted = false;
    this.syncState();
    this.writeMeta();
    if (digest !== null) this.askTurnSummary(digest);
    this.scheduleIdleSummary();
  }

  /** The +/- lines of the last turn's edit calls' patches, for an agent that does not report line counts. */
  private patchLines(): number[] {
    const model = this.model;
    if (model === null || model.turns.length === 0) return [0, 0];
    let added = 0;
    let removed = 0;
    const walk = (items: Item[]): void => {
      for (const item of items) {
        const result = item.result;
        if (item.kind === TOOL && item.category === EDIT && result !== null && result.hasPatch) {
          for (const hunk of result.patch)
            for (const line of hunk.lines) {
              if (line.startsWith("+")) added++;
              else if (line.startsWith("-")) removed++;
            }
        }
        walk(item.children);
      }
    };
    walk(model.turns[model.turns.length - 1].body.children);
    return [added, removed];
  }

  /** The commits HEAD gained since the last look (the first is the session's baseline): one event each. */
  private writeCommits(at: number): void {
    const folder = this.meta.folder;
    const head = this.commits.head(folder);
    if (head.length === 0) return;
    const from = this.head;
    this.head = head;
    if (from.length === 0 || from === head) return;
    for (const commit of this.commits.commitsSince(folder, from, head)) {
      this.emit(COMMIT, at, { sha: commit.sha, subject: commit.subject, added: commit.added, removed: commit.removed, files: commit.files });
    }
  }

  /** Ask for a turn summary when the setting includes them. */
  private askTurnSummary(digest: TurnDigest): void {
    if (this.summaries !== "turn" && this.summaries !== "both") return;
    const fn = this.onTurnSummary;
    if (fn !== null) fn(digest);
  }

  /** Ask for a session summary when the setting includes it, at most once this turn count and interval. */
  summarizeIfIdle(now: number): boolean {
    if (this.summaries !== "session" && this.summaries !== "both") return false;
    if (this.base === WORKING || this.requests.size > 0) return false;
    if (this.lastTurnEndAt <= 0 || now - this.lastTurnEndAt < this.summaryIdleMs) return false;
    if (this.meta.turns <= this.lastSummaryTurns) return false;
    if (this.lastSummaryAt > 0 && now - this.lastSummaryAt < this.summaryEveryMs) return false;
    const fn = this.onSessionSummary;
    if (fn === null) return false;
    const turns: TurnDigest[] = [];
    for (const digest of this.recent) turns.push(digest);
    fn(this.conversation.title, this.meta.summary, turns);
    return true;
  }

  private scheduleIdleSummary(): void {
    this.clearIdleSummary();
    if (this.summaryIdleMs <= 0) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      // A timer's callback is a place work runs from: on the trail, so a crash here names it.
      const at = trail.within("journal", "idle summary");
      this.summarizeIfIdle(Date.now());
      trail.leave(at);
    }, this.summaryIdleMs);
  }

  private clearIdleSummary(): void {
    if (this.idleTimer === null) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private facts(facts: CallFacts, at: number): void {
    if (facts.todos !== null) {
      const items: unknown[] = [];
      const texts: string[] = [];
      for (const todo of facts.todos) {
        items.push({ text: todo.text, status: todo.state });
        texts.push(todo.text + "\u0000" + todo.state);
      }
      const joined = texts.join("\u0001");
      if (joined !== this.todosText) {
        this.todosText = joined;
        this.emit(TODOS, at, { items: items });
      }
    }
    if (facts.category === EDIT && facts.paths !== null) for (const path of facts.paths) this.addFile(path);
  }

  private addFile(path: string): void {
    const rel = relativeTo(this.meta.folder, path);
    if (rel.length > 0 && !this.files.includes(rel)) this.files.push(rel);
  }

  private syncState(): void {
    const state = this.requests.size > 0 ? WAITING : this.base;
    this.meta.state = state;
  }

  private emit(kind: string, at: number, fields: unknown): void {
    const time = at > 0 ? at : Date.now();
    this.begun = true;
    this.sink.event(this.meta.agent, this.meta.id, kind, time, fields);
  }

  private writeMeta(): void {
    if (!this.begun) return;
    const conversation = this.conversation;
    const info = this.info;
    this.meta.folder = conversation.folder;
    this.meta.title = conversation.title;
    const model = conversation.model.model;
    this.meta.model = model.length > 0 ? model : info !== null && info.modelId.length > 0 ? info.modelId : conversation.modelName;
    if (info !== null && info.transcriptPath.length > 0) this.meta.transcript = info.transcriptPath;
    this.meta.updatedMs = Date.now();
    this.meta.pid = process.pid;
    this.sink.meta(this.meta);
  }
}
