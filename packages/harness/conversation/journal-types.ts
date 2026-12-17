// What lightcode records about a session, agent-neutral (ASSISTANT.md, Records): the session's
// meta (a whole record, written over as it changes), its events (a timeline, appended) and its
// transcript (the conversation itself, appended). The conversation's journal makes them
// (journal.ts, transcript.ts) and hands them to a sink; the app's records store
// (src/services/records.ts) keeps them under ~/.lightcode/records/sessions/<lightcode id>/, as
// meta.json, events.jsonl and transcript.jsonl. lightcode names the session when it starts and the
// agent's own id follows in the meta's `agentSession`; an event line is
// `{"v":1,"at":<epoch ms>,"kind":<kind>, ...fields}`. A transcript line is
// `{"v":1,"at":<epoch ms>,"events":[<event>, ...]}`: the agent-neutral events of event-types.ts as
// the agent plugin sent them, one batch per line. Streaming text deltas are folded into one text
// event when their block closes, a call's partial input is dropped when its whole input follows,
// and the process state, the live status and an `at` event are not written (the line's own `at`
// carries the time).
//
// The kinds and their fields (every field always present, "" / 0 / [] when unknown):
//   turn.start      from ("user" | "assistant" | "queue" | "task" | another sender), text (the
//                   prompt's first 500 characters)
//   turn.end        ms, costUsd, tokensIn, tokensOut, cacheRead, cacheWrite, thinking (this turn's
//                   own, not the session's running totals), outcome ("ok" | "error" |
//                   "interrupted" | "limit"), reason (the agent's words for a turn that did not end
//                   ok), calls (tool calls the turn made), tools (those calls by category:
//                   {read, edit, run, search, agent, other}), added, removed (lines the turn's
//                   edits added and removed), context, contextSize (tokens in the context window
//                   at the turn's end, and its size; 0 when the agent does not say), model, agent
//                   (what ran the turn), failedCalls (its tool calls whose result was an error)
//   request.open    id, kind (the request's category: "permission" | "question" | "plan" | ...),
//                   name, summary
//   request.answer  id, kind, waitedMs, by ("user" | "assistant" | "agent" for one the agent
//                   withdrew or answered itself), outcome ("answered" | "cancelled")
//   files           paths (folder-relative, the files the turn changed)
//   commit          sha, subject, added, removed, files (a count) (one event per commit HEAD gained
//                   while the session ran, read from git once the turn ends)
//   todos           items ([{text, status}]: the agent's todo list as it last wrote it)
//   subagent.start  id (the call), agentType, description, background (boolean)
//   subagent.end    id, status ("done" | "failed" | "stopped"), summary
//   limit           resetsAt (epoch seconds, 0 unknown), text
//   note            tag ("decision" | "finding" | "outcome" | "blocker" | "remember" | "user"),
//                   text, by ("agent" | "user"); a field of an event never takes the names v, at or kind
//   summary         scope ("turn" | "session"), text
//   skill           id (the run's: the call that loaded the skill, or the time a typed one started),
//                   skill, typed (boolean: the user typed it), state ("done" | "failed" | ...),
//                   startedMs, endedMs, calls (the calls the turn made after it); a run seen again
//                   (a resumed session shown) is written again, and a reader keeps the last line of each id
//   message.in      from, text (a message another session or the assistant sent this one)
//   folder.add      path, mode ("read" | "write")
//   access.request  id, path, mode, reason
//   access.answer   id, granted (boolean), by
//   state           state (the meta's state as it changed; see SessionRecordMeta.state)
//   process         phase ("start" | "stop"), why (for a stop: "quit" | "crash" | "restart" |
//                   "reset" | "exit <code>"; for a start: "new" | "resume" | "restart"), pid
//   compact         context, contextSize (the window's fill when the compaction ran), auto
//                   (boolean: the agent compacted on its own)
//   subagent.run    id (the call), agent, model, description, ms, costUsd, tokensIn, tokensOut,
//                   cacheRead, cacheWrite, outcome ("done" | "failed" | "stopped"): a subagent that
//                   ran in a process of its own (lightcode's Task), its cost counted here and in
//                   the session's subagent totals, not in its turns' own
//   device.run      device, command, code, ms, allowed ("once" | "session" | "project" | "always")
//   device.push     device, from, to, code, ms, allowed
//   device.pull     device, from, to, code, ms, allowed
//   device.sync     device, folder, code, ms, allowed
//
// The account's rate limits have a timeline of their own, records/limits/<agent>.jsonl, appended
// whenever the agent reports them: {v, at, fiveHour, fiveHourResets, week, weekResets} (percent
// used, epoch seconds).

/** The version an event line and a meta carry (`v`). */
export const JOURNAL_VERSION = 1;

/** A new lightcode session id: the start time in base36, a dash, and six random base36 characters (time-sortable and short). */
export const newSessionId = (): string => {
  const chars = "0123456789abcdefghijklmnopqrstuvwxyz";
  let tail = "";
  for (let i = 0; i < 6; i++) tail += chars.charAt(Math.floor(Math.random() * chars.length));
  return Date.now().toString(36) + "-" + tail;
};

export const TURN_START = "turn.start";
export const TURN_END = "turn.end";
export const REQUEST_OPEN = "request.open";
export const REQUEST_ANSWER = "request.answer";
export const FILES = "files";
export const COMMIT = "commit";
export const TODOS = "todos";
export const SUBAGENT_START = "subagent.start";
export const SUBAGENT_END = "subagent.end";
export const LIMIT = "limit";
export const NOTE = "note";
export const SUMMARY = "summary";
export const MESSAGE_IN = "message.in";
export const FOLDER_ADD = "folder.add";
export const ACCESS_REQUEST = "access.request";
export const ACCESS_ANSWER = "access.answer";
export const STATE = "state";
export const SKILL = "skill";
export const PROCESS = "process";
export const COMPACT = "compact";
export const SUBAGENT_RUN = "subagent.run";
export const DEVICE_RUN = "device.run";
export const DEVICE_PUSH = "device.push";
export const DEVICE_PULL = "device.pull";
export const DEVICE_SYNC = "device.sync";

/** A session's states: a turn runs; a request waits for the user; nothing runs; the last turn failed; a rate limit holds it; its process ended. */
export const WORKING = "working";
export const WAITING = "waiting";
export const IDLE = "idle";
export const FAILED = "failed";
export const LIMITED = "limited";
export const STOPPED = "stopped";

/** A session's record as meta.json keeps it (toJson builds the literal written). */
export class SessionRecordMeta {
  /** lightcode's session id (the records folder `sessions/<id>/`), and the agent's id ("claude", or a plugin agent's). */
  id = "";
  agent = "";
  /** The agent's own session id (Claude Code's, the ACP agent's): "" until it names one. */
  agentSession = "";
  /** The harness the session ran in (coding, assistant, jobs); "" from a record before this field. */
  harness = "";
  /** The agent sessions this lightcode session held before the current one, oldest first. */
  held: AgentHeld[] = [];
  /** The turn the current agent took over at, and when it started (epoch ms); 0 for the first agent. */
  agentFromTurn = 0;
  agentStartedMs = 0;
  /** The project's id (records' projects/<id>/) and the folder the session started in (its real path). */
  project = "";
  folder = "";
  /** Every folder the session may write in, the one it started in first. */
  folders: string[] = [];
  title = "";
  /** One of WORKING, WAITING, IDLE, FAILED, LIMITED, STOPPED. */
  state = "";
  /** The task it works on (a task id in projects/<project>/tasks.jsonl; "" for none). */
  task = "";
  startedMs = 0;
  updatedMs = 0;
  turns = 0;
  /** Running totals across the session's turns. */
  costUsd = 0;
  tokensIn = 0;
  tokensOut = 0;
  cacheRead = 0;
  cacheWrite = 0;
  thinking = 0;
  /** The last turn's outcome and reason (turn.end's). */
  outcome = "";
  reason = "";
  model = "";
  /** The process running it now (0 when none), and the lightcode it runs in (its pid). */
  pid = 0;
  /** Where the agent keeps the transcript ("" when it does not say). */
  transcript = "";
  /** What its subagent runs in processes of their own cost (subagent.run events), beside the turns' own costUsd. */
  subagentCostUsd = 0;
  subagentTokens = 0;
  /** The latest session summary (the last `summary` event of scope "session"; "" before one). */
  summary = "";
  // The fields below are the session store's (what a resume and the Sessions tab read back:
  // src/services/sessions.ts), never the journal's; the records store merges each writer's own
  // fields into one meta, so neither writes over the other's.
  /** Who gave the title: "claude" (a cheap model's), "user" (/rename), "" when no one did. */
  titleBy = "";
  effort = "";
  /** The context window the agent last reported (0: not seen). */
  contextWindow = 0;
  /** The commit HEAD was on when the session started ("" before its first turn). */
  baseCommit = "";
  /** The file the code column last showed in it (folder-relative), opened again on a resume. */
  file = "";

  /**
   * Hand the current agent session over at `at` (epoch ms): it joins `held` with the turns it ran
   * and the times it started and ended, and the current pair is cleared for the next agent. A
   * session with no agent session id yet has nothing to hold.
   */
  handOver(at: number): void {
    if (this.agentSession.length === 0) return;
    const h = new AgentHeld();
    h.agent = this.agent;
    h.session = this.agentSession;
    h.fromTurn = this.agentFromTurn;
    h.toTurn = this.turns;
    h.startedMs = this.agentStartedMs;
    h.endedMs = at;
    this.held.push(h);
    this.agentSession = "";
    this.agentFromTurn = this.turns;
    this.agentStartedMs = at;
  }

  toJson(): unknown {
    const folders: unknown[] = [];
    for (const f of this.folders) folders.push(f);
    const held: unknown[] = [];
    for (const h of this.held) held.push(h.toJson());
    return {
      v: JOURNAL_VERSION,
      id: this.id,
      agent: this.agent,
      harness: this.harness,
      agentSession: this.agentSession,
      held,
      agentFromTurn: this.agentFromTurn,
      agentStartedMs: this.agentStartedMs,
      project: this.project,
      folder: this.folder,
      folders,
      title: this.title,
      state: this.state,
      task: this.task,
      startedMs: this.startedMs,
      updatedMs: this.updatedMs,
      turns: this.turns,
      costUsd: this.costUsd,
      tokensIn: this.tokensIn,
      tokensOut: this.tokensOut,
      cacheRead: this.cacheRead,
      cacheWrite: this.cacheWrite,
      thinking: this.thinking,
      outcome: this.outcome,
      reason: this.reason,
      model: this.model,
      pid: this.pid,
      transcript: this.transcript,
      summary: this.summary,
      subagentCostUsd: this.subagentCostUsd,
      subagentTokens: this.subagentTokens,
      titleBy: this.titleBy,
      effort: this.effort,
      contextWindow: this.contextWindow,
      baseCommit: this.baseCommit,
      file: this.file,
    };
  }
}

/**
 * An agent session a lightcode session held before the current one, as `meta.json` keeps it under
 * `held` (oldest first): the agent, its own session id, the machine it ran on ("" on this machine),
 * the turns it ran from and to, and when it started and ended (epoch ms).
 */
export class AgentHeld {
  agent = "";
  session = "";
  /** The machine it ran on: "" for this machine, else the linked machine's name. */
  machine = "";
  fromTurn = 0;
  toTurn = 0;
  startedMs = 0;
  endedMs = 0;

  toJson(): unknown {
    return {
      agent: this.agent,
      session: this.session,
      machine: this.machine,
      fromTurn: this.fromTurn,
      toTurn: this.toTurn,
      startedMs: this.startedMs,
      endedMs: this.endedMs,
    };
  }
}

/** A session's key in listings and queries: the agent and its own session id (a record from before lightcode ids keeps its id). */
export const sessionKeyOf = (m: SessionRecordMeta): string => m.agent + "-" + (m.agentSession.length > 0 ? m.agentSession : m.id);

/** Where a session's journal goes: the app's records store, or a test's. */
export abstract class JournalSink {
  /** Append event `kind` at `at` (epoch ms) with `fields`, a literal of the kind's fields (no class instances). */
  abstract event(agent: string, session: string, kind: string, at: number, fields: unknown): void;
  /** Append one transcript line for `session`: `events` at `at` (epoch ms), a literal list of plain events (no class instances). A sink that keeps no transcript does nothing. */
  transcriptEvents(_agent: string, _session: string, _at: number, _events: unknown): void {}
  /** Write session `m.id`'s meta whole, for `m.agent`. */
  abstract meta(m: SessionRecordMeta): void;
}

/** A task's states: not started, under way, waiting on something, its session finished and it awaits the user's review, finished, given up. */
export const TASK_TODO = "todo";
export const TASK_DOING = "doing";
export const TASK_BLOCKED = "blocked";
export const TASK_REVIEW = "review";
export const TASK_DONE = "done";
export const TASK_DROPPED = "dropped";
export const TASK_STATES: string[] = [TASK_TODO, TASK_DOING, TASK_BLOCKED, TASK_REVIEW, TASK_DONE, TASK_DROPPED];

/**
 * A project's task as projects/<project>/tasks.jsonl keeps it: one line per revision, appended by the
 * hub (the file's one writer), the last line of each id its current state. `sessions` are the
 * session keys (`<agent>-<id>`) that worked on it; `by` who made this revision ("user",
 * "assistant", or a session key).
 */
export class TaskRecord {
  id = "";
  rev = 0;
  project = "";
  title = "";
  state = "";
  sessions: string[] = [];
  by = "";
  note = "";
  /** When the task is due (epoch ms; 0 for none), and whether its time of day matters (false: due all that day). */
  due = 0;
  hasTime = false;
  /** What kind of thing it is ("deadline", "question", "form", "login", ...; "" for none). */
  kind = "";
  /** A URL or a path in the project ("" for none). */
  link = "";
  /** The harness or plugin that made it ("" for none). */
  source = "";
  createdMs = 0;
  updatedMs = 0;

  toJson(): unknown {
    const sessions: unknown[] = [];
    for (const s of this.sessions) sessions.push(s);
    return {
      v: JOURNAL_VERSION,
      id: this.id,
      rev: this.rev,
      project: this.project,
      title: this.title,
      state: this.state,
      sessions,
      by: this.by,
      note: this.note,
      due: this.due,
      hasTime: this.hasTime,
      kind: this.kind,
      link: this.link,
      source: this.source,
      createdMs: this.createdMs,
      updatedMs: this.updatedMs,
    };
  }
}
