// The conversation, whichever agent it is with: the model the views draw (model.ts), the status the
// band shows (status-info.ts), the session's title, the commit it started on and its record in
// lightcode's store, and the agent (conversation/agent.ts) that does what the user asks: it starts its
// process, writes what the user sends, reads its messages into the model, and keeps its sessions.
// A conversation is new (the agent starts on the first message) or resumes a session, which the
// agent shows and resumes on the next message. lightcode's own tools put requests to the user here
// too (asks): their replies go to the tool, not the agent.
import { signal } from "@lightstart/light/signals";
import { recordOf, str } from "@lightstart/lib/json.ts";
import { Agent, ImageBlock } from "./agent.ts";
import { openRequest } from "./events.ts";
import { AGENT, ChatModel, Item, NOTICE, PROMPT, TEXT, THINKING, TOOL } from "./model.ts";
import { Answer, Ask, Reply, replyText } from "./requests.ts";
import { StatusInfo } from "./status-info.ts";
import { SessionStore } from "./session-store.ts";
import type { Journal } from "./journal.ts";
import { EventRing } from "./event-ring.ts";
import { applyTranscript } from "./transcript.ts";


export class Exchange {
  prompt = "";
  reply = "";
}

/** The choice an access request's panel offers for a grant. */
const ACCESS_GRANT = "Grant write access";

/** The folder an access request names (the plugin puts it in the request's input). */
const accessPathOf = (item: Item): string => {
  const input = recordOf(item.input);
  return input !== null ? str(input["path"]) : "";
};

export class Conversation {
  model = new ChatModel();
  /** The folder it works in. */
  readonly folder: string;
  /** Every folder the session may write in, `folder` first (its links resolved where they are added; ASSISTANT.md, Folders and access). */
  folders: string[] = [];
  /** The agent it talks to (Claude Code unless another was chosen). */
  agent: Agent;
  /** The command that runs the agent ("" for its own default), and flags added to it (tests: a fake's fixture, `--no-session-persistence`). */
  executable = "claude";
  extraArgs: string[] = [];
  /** The model alias for the agent's next start ("opus[1m]"); "" for its default. */
  modelName = "";
  effort = "";
  /** The session the next start resumes ("" for a new one). */
  resumeId = "";
  /** A transcript to give the agent's next start as its history (/handoff), once: taken by that start. */
  seed = "";
  title = "";
  /** The commit HEAD was on when this new session's first message went (kept as its record's baseCommit). */
  headAtStart = "";
  /** The conversation's revision: it moves with each change the conversation makes, its model, status, session or agent, for what follows the whole conversation. */
  readonly revision = signal(0);
  /** Called with lines worth logging and showing: process events, errors. */
  onNote: ((text: string) => void) | null = null;
  /** Called with every line written to the agent (tests read the exact text here). */
  onWrite: ((line: string) => void) | null = null;
  /** The app's session records (null before one is made; --ephemeral's are this run's memory). */
  store: SessionStore | null = null;
  /** What the status bar shows about this session. */
  info = new StatusInfo();
  /** What the session records (null: nothing is journaled). */
  journal: Journal | null = null;
  /** The event batches a viewer of this session follows (src/hub/control.ts), latest kept. */
  readonly events = new EventRing();
  /** The requests lightcode's own tools put to the user, by request id. */
  private asks = new Map<string, Ask>();
  private askSeq = 0;

  constructor(folder: string) {
    this.folder = folder;
    this.folders = [folder];
    // None until a plugin's is chosen (Claude Code's comes with the built-in claude plugin).
    this.agent = new Agent();
  }

  get started(): boolean {
    return this.agent.started();
  }

  /** The agent was started and has said nothing yet (it loads the session it resumes). */
  get starting(): boolean {
    return this.agent.starting();
  }

  get running(): boolean {
    return this.model.running || this.model.pending.length > 0;
  }

  /** The model `name` as the status names it before the agent reports one: for an agent that takes any (Claude Code's aliases), or one it offers; "" else. */
  modelHintFor(name: string): string {
    const choices = this.agent.choices();
    if (choices.anyModel) return name;
    for (const o of choices.models) if (o.value === name) return name;
    return "";
  }

  /** Tell whoever follows the conversation that it changed. */
  changed(): void {
    this.revision.value = this.revision.peek() + 1;
  }

  note(text: string): void {
    const fn = this.onNote;
    if (fn !== null) fn(text);
  }

  /** The agent whose limits the status shows: the chosen one, the light agent's before a plugin's is chosen. */
  private limitAgent(): string {
    const id = this.agent.id();
    return id.length > 0 ? id : "light-agent";
  }

  /** A fresh status, with the last rate limits the chosen agent saw and the session's stored cost. */
  freshInfo(): StatusInfo {
    const info = new StatusInfo();
    info.effort = this.effort;
    info.modelHint = this.modelHintFor(this.modelName);
    info.cwd = this.folder;
    const store = this.store;
    if (store !== null) {
      const l = store.limits(this.limitAgent());
      info.fiveHourPct = l.fiveHour.usedPercent;
      info.fiveHourResets = l.fiveHour.resetsAt;
      info.weekPct = l.sevenDay.usedPercent;
      info.weekResets = l.sevenDay.resetsAt;
    }
    return info;
  }

  /** Show the chosen agent's last rate limits (another agent's are not its own). */
  refreshLimits(): void {
    const info = this.info;
    info.fiveHourPct = -1;
    info.fiveHourResets = 0;
    info.weekPct = -1;
    info.weekResets = 0;
    const store = this.store;
    if (store === null) return;
    const l = store.limits(this.limitAgent());
    info.fiveHourPct = l.fiveHour.usedPercent;
    info.fiveHourResets = l.fiveHour.resetsAt;
    info.weekPct = l.sevenDay.usedPercent;
    info.weekResets = l.sevenDay.resetsAt;
  }

  /** Start the agent's process and session now when the agent does that before any message (its choices come with its session); a failure is noted. */
  prepare(): void {
    const error = this.agent.prepare();
    if (error.length > 0) this.note("cannot start " + this.agent.name() + ": " + error);
  }

  /** Stop the agent and start over with an empty chat. */
  reset(): void {
    this.startOver();
    if (this.journal !== null) {
      this.journal.startSession();
      this.journal.setFolders(this.folders);
    }
    this.changed();
  }

  /** What a reset and a resume both do: an empty chat, no agent running, no session named. */
  private startOver(): void {
    this.events.reset();
    this.folders = [this.folder];
    this.agent.reset();
    this.settleAsks(true);
    this.info = this.freshInfo();
    this.model = new ChatModel();
    this.resumeId = "";
    this.seed = "";
    this.title = "";
    this.headAtStart = "";
  }

  /** The transcript the next start takes as its history, once ("" when there is none). */
  takeSeed(): string {
    const seed = this.seed;
    this.seed = "";
    return seed;
  }

  /** Add `path`, a real folder not among the session's, to its folders (api.folders.add); false when it is already one. The agent gets it when its turn ends. */
  addFolder(path: string): boolean {
    if (this.folders.includes(path)) return false;
    this.folders.push(path);
    if (this.journal !== null) this.journal.addFolder(path);
    this.agent.restartAtTurnEnd();
    this.changed();
    return true;
  }

  /** Show session `id` (the agent's session id); the next message resumes it, in its lightcode record when one matches. When the record has a transcript, it is drawn here and the agent only continues the session. */
  resume(id: string, title: string): void {
    this.startOver();
    // A record reached by an old (held) agent session id resumes with its current agent and its
    // current agent session, not the id the user picked.
    const store = this.store;
    const meta = store !== null ? store.session(id, this.folder) : null;
    const current = meta !== null ? meta.id : id;
    this.resumeId = current;
    this.title = title;
    // The model the session ran on, as lightcode last started or switched it.
    const transcript = store !== null ? store.transcript(id, this.folder) : "";
    const drawn = transcript.length > 0;
    if (meta !== null && meta.folders.length > 0) {
      this.folders = [];
      for (const f of meta.folders) this.folders.push(f);
    }
    if (meta !== null && meta.model.length > 0) this.modelName = meta.model;
    // Named by that model until the agent reports one, its window the one stored.
    this.info.modelHint = this.modelHintFor(this.modelName);
    if (meta !== null && meta.contextWindow > 0) this.info.knownWindow = meta.contextWindow;
    const journal = this.journal;
    if (journal !== null) {
      journal.startSession();
      journal.setFolders(this.folders);
      journal.continueSession(meta !== null && meta.recordId.length > 0 ? meta.recordId : journal.meta.id, current, meta !== null ? meta.costUsd : 0, meta !== null ? meta.thinkingTokens : 0);
      journal.beginHistory();
    }
    // The history is lightcode's own: drawn before the agent reopens its session, which then
    // draws nothing. Nothing is recorded again (the journal stays in history mode until a send).
    // The transcript's status is the old process's; the record's model and window start the next one.
    if (drawn) applyTranscript(transcript, this.model, new StatusInfo());
    this.agent.resume(current, drawn);
    this.changed();
  }

  /** The next agent starts an agent session of its own (/handoff): the resume id and the old model's session id go; the chat stays. */
  forgetAgentSession(): void {
    this.resumeId = "";
    this.model.sessionId = "";
    this.info.sessionId = "";
  }

  /** Read the part of the session before the part shown; false when there is none. */
  loadEarlier(): boolean {
    const model = this.model;
    const info = this.info;
    if (this.journal !== null) this.journal.beginHistory();
    this.model = new ChatModel();
    this.info = this.freshInfo();
    try {
      if (this.agent.loadEarlier()) return true;
    } catch {
      // Fall through: put back what was there.
    }
    if (this.journal !== null) this.journal.endHistory();
    this.model = model;
    this.info = info;
    return false;
  }

  /** A line from the agent's process, as if it had written it (tests, replays). */
  receive(line: string): void {
    this.agent.receive(line);
  }

  /** The session's id: the agent's once it reported one, else the one being resumed. */
  get sessionId(): string {
    const id = this.agent.sessionId();
    return id.length > 0 ? id : this.resumeId;
  }

  /** The session's first prompt and the start of the agent's first answer, for a title. */
  firstExchange(): Exchange {
    const e = new Exchange();
    for (const t of this.model.turns) {
      const p = t.prompt;
      if (p === null || p.kind !== PROMPT || p.text.trim().length === 0) continue;
      e.prompt = p.text;
      for (const item of t.body.children)
        if (item.kind === TEXT && item.text.trim().length > 0) {
          e.reply = item.text;
          break;
        }
      break;
    }
    return e;
  }

  /** Send a message (queued by the agent while a turn runs). Answers "" or why it could not. */
  send(text: string, images: ImageBlock[], from: string = ""): string {
    if (this.journal !== null) this.journal.sent(from, text);
    return this.agent.send(text, images, from);
  }

  /** Switch the agent's mode (plan mode and back); starts the agent when it is not running. Answers "" or why not. */
  setMode(mode: string): string {
    return this.agent.setMode(mode);
  }

  /** The model for this session: live when the agent runs, else for its start; kept in the session's record. */
  setModel(name: string): void {
    this.modelName = name;
    // Named by the alias until the agent answers with the new model; its window is the alias's.
    this.info.modelHint = name;
    this.info.modelId = "";
    this.info.contextSize = 0;
    this.info.knownWindow = 0;
    this.agent.setModel(name);
    const store = this.store;
    const id = this.sessionId;
    if (store !== null && id.length > 0) {
      const meta = store.sessionOrNew(id, this.folder);
      meta.model = name;
      meta.contextWindow = 0;
      meta.agent = this.agent.id();
      store.saveSession(meta);
    }
    this.changed();
  }

  setEffort(level: string): void {
    this.effort = level;
    this.info.effort = level;
    this.agent.setEffort(level);
    this.changed();
  }

  /** Read what the subagent that call `item` ran did into its card. Answers whether it was found. */
  loadSubagent(item: Item): boolean {
    return this.agent.loadSubagent(item);
  }

  /** A press on `item` in a pane: a tool call, a thought or a notice opens or closes; a subagent's card opening with nothing in it yet loads its transcript. Answers a notice for the user, "" for none. */
  toggle(item: Item): string {
    if (item.kind !== TOOL && item.kind !== THINKING && item.kind !== NOTICE) return "";
    item.expanded = !item.expanded;
    const missing = item.expanded && item.kind === TOOL && item.category === AGENT && item.children.length === 0 && !this.loadSubagent(item);
    this.model.touch(item);
    return missing ? "no transcript for this subagent" : "";
  }

  interrupt(): void {
    this.model.interrupted = true;
    if (this.journal !== null) this.journal.interruptedTurn();
    this.agent.interrupt();
  }

  /** Take back the messages queued and not yet taken up; "" or why not (their texts come in the model's `withdrawn`). */
  withdraw(): string {
    return this.agent.withdraw();
  }

  /** Ask the agent a side question, answered in the chat apart from the conversation; "" or why not. */
  sideQuestion(question: string): string {
    return this.agent.sideQuestion(question);
  }

  /** Answer request `item` with the user's reply: the tool's that asked, else the agent's. */
  respond(item: Item, reply: Reply): void {
    const granted = item.category === "access" && reply.state === "answered" && reply.answers.some((a) => a.labels.includes(ACCESS_GRANT));
    this.settle(item, reply, "user", granted);
  }

  /**
   * Answer the open access request for `path` as `by` (the assistant through the control endpoint);
   * "" when the request was settled, else why not. Only an access request is ever settled here.
   */
  answerAccess(path: string, grant: boolean, reason: string, by: string): string {
    const wanted = path.trim();
    if (wanted.length === 0) return "path is empty";
    for (const item of this.model.openRequests()) {
      if (item.category !== "access") continue;
      if (accessPathOf(item) !== wanted) continue;
      const reply = new Reply("answered");
      const answer = new Answer("Write access to " + wanted, false);
      answer.labels.push(grant ? ACCESS_GRANT : "Deny");
      answer.text = reason;
      reply.answers.push(answer);
      reply.message = reason;
      this.settle(item, reply, by, grant);
      return "";
    }
    return "no open access request for " + wanted;
  }

  private settle(item: Item, reply: Reply, by: string, granted: boolean): void {
    if (this.journal !== null) {
      if (item.category === "access") this.journal.accessAnswered(item.requestId, granted, by);
      else this.journal.answered(item.requestId, reply.state);
    }
    const ask = this.asks.get(item.requestId);
    if (ask === undefined) {
      this.agent.respond(item, reply);
      return;
    }
    this.asks.delete(item.requestId);
    this.model.settle(item.requestId, reply.state);
    const fn = ask.onReplied;
    if (fn !== null) fn(replyText(reply));
    this.changed();
  }

  /** Put `request` (a request event's fields) to the user for one of lightcode's own tools, under `parent` when it names a call; `ask` hears the reply. */
  ask(ask: Ask, request: unknown, parent = ""): void {
    const id = "ask" + String(++this.askSeq);
    const item = openRequest(this.model, id, request, parent);
    if (item === null) {
      const fn = ask.onReplied;
      if (fn !== null) fn(replyText(new Reply("cancelled")));
      return;
    }
    this.asks.set(id, ask);
    if (this.journal !== null) this.journal.requestOpened(item);
    this.changed();
  }

  /** Asks whose request went away (its turn ended) are answered "cancelled"; with `all`, every one, its request withdrawn. */
  settleAsks(all: boolean): void {
    if (this.asks.size === 0) return;
    const open = new Set<string>();
    if (!all) for (const item of this.model.openRequests()) open.add(item.requestId);
    for (const id of Array.from(this.asks.keys())) {
      if (open.has(id)) continue;
      const ask = this.asks.get(id);
      this.asks.delete(id);
      this.model.cancelRequest(id);
      const fn = ask !== undefined ? ask.onReplied : null;
      if (fn !== null) fn(replyText(new Reply("cancelled")));
    }
  }

  write(line: string): void {
    this.agent.write(line);
  }

  /** Let the agent end after its turn, killing it after a grace period. */
  stop(): void {
    if (this.journal !== null) this.journal.stopped();
    this.agent.stop();
  }

  kill(): void {
    if (this.journal !== null) this.journal.stopped();
    this.agent.kill();
  }
}
