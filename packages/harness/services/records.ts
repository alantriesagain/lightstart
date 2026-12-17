// The records store (ASSISTANT.md, Records): what a session did, under ~/.lightcode/records/ by
// default, as a whole meta.json per session, an appended events.jsonl timeline and a project.json
// per project. Each session's files have one writer and every read comes from disk, so two
// lightcodes may share a root. A store made with an empty root keeps the same metas and a bounded
// timeline in memory for this run and writes nothing: that is records off for a test, a selftest or
// --ephemeral. Natively class instances do not stringify, so a meta is written as the literal its
// toJson builds, an event line as JSON text assembled from its fields, and a read parses short-lived
// values into classes.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { errorMessage, listOf, num, objectText, parseJson, recordOf, str, strs } from "@lightstart/lib/json.ts";
import { readTextOr, realPath, writeAtomic } from "@lightstart/lib/fs.ts";
import { agentId } from "../conversation/agent-id.ts";
import { AgentHeld, IDLE, JOURNAL_VERSION, JournalSink, SessionRecordMeta, SKILL, TaskRecord } from "../conversation/journal-types.ts";
import type { Limits } from "../conversation/session-store.ts";
import { ProjectRecord, projectOf } from "./projects.ts";
import { Store } from "./store.ts";
import { identity } from "../identity.ts";

/** How long a miss in the agent session index waits before the store is read again (ms). */
const REINDEX_MS = 5000;

/** A part of a file or folder name: every character outside [A-Za-z0-9._-] becomes "_". */
const namePart = (text: string): string => text.replace(/[^A-Za-z0-9._-]/g, "_");

/** The agent sessions a meta held before the current one, from its `held` list (empty when absent). */
const heldOf = (value: unknown): AgentHeld[] => {
  const out: AgentHeld[] = [];
  for (const item of listOf(value)) {
    const r = recordOf(item);
    if (r === null) continue;
    const h = new AgentHeld();
    h.agent = agentId(str(r["agent"]));
    h.session = str(r["session"]);
    h.machine = str(r["machine"]);
    h.fromTurn = num(r["fromTurn"], 0);
    h.toTurn = num(r["toTurn"], 0);
    h.startedMs = num(r["startedMs"], 0);
    h.endedMs = num(r["endedMs"], 0);
    out.push(h);
  }
  return out;
};

/**
 * A meta as `meta.json` holds it, `folder` the name under sessions/ it was read from. A record
 * from before lightcode ids has no `agentSession`: its folder `<agent>-<id>` is its lightcode id
 * and its meta's id is the agent's, so it is read that way without moving the file.
 */
const metaOf = (value: unknown, folder: string): SessionRecordMeta | null => {
  const r = recordOf(value);
  if (r === null) return null;
  const m = new SessionRecordMeta();
  m.id = str(r["id"]);
  m.agent = agentId(str(r["agent"]));
  m.harness = str(r["harness"]);
  const named = r["agentSession"] !== undefined;
  m.agentSession = str(r["agentSession"]);
  if (!named && m.id.length > 0) {
    m.agentSession = m.id;
    m.id = folder;
  }
  m.held = heldOf(r["held"]);
  m.agentFromTurn = num(r["agentFromTurn"], 0);
  m.agentStartedMs = num(r["agentStartedMs"], 0);
  m.project = str(r["project"]);
  m.folder = str(r["folder"]);
  m.folders = strs(r["folders"]);
  m.title = str(r["title"]);
  m.state = str(r["state"]);
  m.task = str(r["task"]);
  m.startedMs = num(r["startedMs"], 0);
  m.updatedMs = num(r["updatedMs"], 0);
  m.turns = num(r["turns"], 0);
  m.costUsd = num(r["costUsd"], 0);
  m.tokensIn = num(r["tokensIn"], 0);
  m.tokensOut = num(r["tokensOut"], 0);
  m.cacheRead = num(r["cacheRead"], 0);
  m.cacheWrite = num(r["cacheWrite"], 0);
  m.thinking = num(r["thinking"], 0);
  m.outcome = str(r["outcome"]);
  m.reason = str(r["reason"]);
  m.model = str(r["model"]);
  m.pid = num(r["pid"], 0);
  m.transcript = str(r["transcript"]);
  m.summary = str(r["summary"]);
  m.subagentCostUsd = num(r["subagentCostUsd"], 0);
  m.subagentTokens = num(r["subagentTokens"], 0);
  m.titleBy = str(r["titleBy"]);
  m.effort = str(r["effort"]);
  m.contextWindow = num(r["contextWindow"], 0);
  m.baseCommit = str(r["baseCommit"]);
  m.file = str(r["file"]);
  return m;
};

const projectOfText = (text: string): ProjectRecord | null => {
  const r = recordOf(parseJson(text));
  if (r === null) return null;
  const p = new ProjectRecord();
  p.id = str(r["id"]);
  p.name = str(r["name"]);
  p.rootCommit = str(r["rootCommit"]);
  p.folders = strs(r["folders"]);
  p.createdMs = num(r["createdMs"], 0);
  return p;
};

const taskOf = (r: Record<string, unknown>): TaskRecord => {
  const t = new TaskRecord();
  t.id = str(r["id"]);
  t.rev = num(r["rev"], 0);
  t.project = str(r["project"]);
  t.title = str(r["title"]);
  t.state = str(r["state"]);
  t.sessions = strs(r["sessions"]);
  t.by = str(r["by"]);
  t.note = str(r["note"]);
  t.due = num(r["due"], 0);
  t.hasTime = r["hasTime"] === true;
  t.kind = str(r["kind"]);
  t.link = str(r["link"]);
  t.source = str(r["source"]);
  t.createdMs = num(r["createdMs"], 0);
  t.updatedMs = num(r["updatedMs"], 0);
  return t;
};

const hasFolder = (p: ProjectRecord, folder: string): boolean => {
  for (const f of p.folders) if (f === folder) return true;
  return false;
};

const hasString = (values: string[], value: string): boolean => {
  for (const v of values) if (v === value) return true;
  return false;
};

/** The journal's half of a meta (journal-types.ts): what the conversation's timeline writes. */
const copyJournal = (from: SessionRecordMeta, to: SessionRecordMeta): void => {
  to.harness = from.harness;
  to.project = from.project;
  to.folder = from.folder;
  for (const f of from.folders) to.folders.push(f);
  to.held = from.held;
  to.agentFromTurn = from.agentFromTurn;
  to.agentStartedMs = from.agentStartedMs;
  to.state = from.state;
  to.task = from.task;
  to.startedMs = from.startedMs;
  to.updatedMs = from.updatedMs;
  to.turns = from.turns;
  to.costUsd = from.costUsd;
  to.tokensIn = from.tokensIn;
  to.tokensOut = from.tokensOut;
  to.cacheRead = from.cacheRead;
  to.cacheWrite = from.cacheWrite;
  to.thinking = from.thinking;
  to.outcome = from.outcome;
  to.reason = from.reason;
  to.pid = from.pid;
  to.transcript = from.transcript;
  to.summary = from.summary;
  to.subagentCostUsd = from.subagentCostUsd;
  to.subagentTokens = from.subagentTokens;
};

/** The session store's half of a meta: a resume and the Sessions tab read these back. */
const copyStore = (from: SessionRecordMeta, to: SessionRecordMeta): void => {
  to.title = from.title;
  to.titleBy = from.titleBy;
  to.model = from.model;
  to.effort = from.effort;
  to.contextWindow = from.contextWindow;
  to.baseCommit = from.baseCommit;
  to.file = from.file;
};

const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** The event lines a memory store keeps per session; older ones are dropped. */
const MEMORY_EVENTS = 2000;
/** The limit lines a memory store keeps per agent. */
const MEMORY_LIMITS = 200;

/** A skill's run as its session's `skill` event keeps it (journal-types.ts). */
export class SkillRunRecord {
  id = "";
  skill = "";
  typed = false;
  state = "";
  startedMs = 0;
  endedMs = 0;
  calls = 0;
}

/** A session's skill runs as read last, and the events file's size then: it is read again only when the size changed. */
class SkillCache {
  size = -1;
  runs = new Map<string, SkillRunRecord>();
}

/** Read the `skill` events out of a session's event lines, the last line of an id winning. */
const skillRunsOf = (lines: string[]): Map<string, SkillRunRecord> => {
  const runs = new Map<string, SkillRunRecord>();
  for (const line of lines) {
    if (line.length === 0) continue;
    const r = recordOf(parseJson(line));
    if (r === null || str(r["kind"]) !== SKILL) continue;
    const id = str(r["id"]);
    if (id.length === 0) continue;
    const run = new SkillRunRecord();
    run.id = id;
    run.skill = str(r["skill"]);
    run.typed = r["typed"] === true;
    run.state = str(r["state"]);
    run.startedMs = num(r["startedMs"], 0);
    run.endedMs = num(r["endedMs"], 0);
    run.calls = num(r["calls"], 0);
    runs.set(id, run);
  }
  return runs;
};

/** The records store: sessions/<id>/meta.json and events.jsonl (lightcode's id; `<agent>-<id>` for an old folder), projects/<id>/project.json. */
export class Records extends JournalSink {
  readonly root: string;
  /** Whether this run's records live in memory only (an empty root): nothing is written. */
  readonly memory: boolean;
  /** Where a write that fails is reported (the file and the error); a failure never throws. */
  onNote: ((text: string) => void) | null = null;
  /** Called after a meta is written, so a view listing the sessions follows it. */
  onChange: (() => void) | null = null;
  /** The last meta known per agent and id: loaded from disk on first touch, merged on each write. */
  private readonly cache = new Map<string, SessionRecordMeta>();
  /** Records by their agent's session id (`agent\u0000agentSession`), built once and kept as metas are written, so a resume does not read every meta. */
  private agentIndex: Map<string, SessionRecordMeta> | null = null;
  /** When the index was last built from the store (epoch ms). */
  private indexedMs = 0;
  /** Each folder's project, so a listing reads git once per folder. */
  private readonly projectByFolder = new Map<string, ProjectRecord>();
  /** Name a folder's project by its path alone, not its repository (`projectOf`'s byPath): the harness says. */
  pathProjects = false;
  /** The timeline of a memory store, per session, oldest lines dropped past MEMORY_EVENTS. */
  private readonly memEvents = new Map<string, string[]>();
  /** A memory store's transcripts, per session, whole for this run. */
  private readonly memTranscripts = new Map<string, string[]>();
  /** Each session's skill runs as last read from its events file, reread only when the file's size changed. */
  private readonly skillCache = new Map<string, SkillCache>();
  /** The latest limit readings of a memory store, per agent, bounded. */
  private readonly memLimits = new Map<string, string[]>();
  /** The last limit reading written or read per agent, to append only when it changes. */
  private readonly lastLimit = new Map<string, string>();

  constructor(root: string) {
    super();
    this.root = root;
    this.memory = root.length === 0;
  }

  static defaultRoot(): string {
    return join(Store.defaultRoot(), "records");
  }

  private keyOf(agent: string, id: string): string {
    return agentId(agent) + "\u0000" + id;
  }

  /** A meta is cached by the id its folder is named for; the agent is a field, not part of the path. */
  private metaKey(id: string): string {
    return id;
  }

  /** The key a record's agent session id indexes it under. */
  private agentKey(agent: string, agentSession: string): string {
    return agentId(agent) + "\u0000" + agentSession;
  }

  /** The index of records by agent session id, built by reading the store once. */
  private index(): Map<string, SessionRecordMeta> {
    let index = this.agentIndex;
    if (index !== null) return index;
    index = new Map<string, SessionRecordMeta>();
    this.indexedMs = Date.now();
    for (const m of this.sessions()) {
      if (m.agentSession.length > 0) index.set(this.agentKey(m.agent, m.agentSession), m);
      for (const h of m.held) if (h.session.length > 0) index.set(this.agentKey(h.agent, h.session), m);
    }
    this.agentIndex = index;
    return index;
  }

  /** Put `m` in the index once it is built, under its current agent session id and every held one. */
  private indexMeta(m: SessionRecordMeta): void {
    const index = this.agentIndex;
    if (index === null) return;
    if (m.agentSession.length > 0) index.set(this.agentKey(m.agent, m.agentSession), m);
    for (const h of m.held) if (h.session.length > 0) index.set(this.agentKey(h.agent, h.session), m);
  }

  private sessionDir(_agent: string, id: string): string {
    return join(this.root, "sessions", namePart(id));
  }

  private metaPath(agent: string, id: string): string {
    return join(this.sessionDir(agent, id), "meta.json");
  }

  private eventsPath(agent: string, id: string): string {
    return join(this.sessionDir(agent, id), "events.jsonl");
  }

  private transcriptPath(agent: string, id: string): string {
    return join(this.sessionDir(agent, id), "transcript.jsonl");
  }

  private projectPath(id: string): string {
    return join(this.root, "projects", namePart(id), "project.json");
  }

  private tasksPath(project: string): string {
    return join(this.root, "projects", namePart(project), "tasks.jsonl");
  }

  private markerPath(folder: string): string {
    return join(this.root, "imported", hashOf(realPath(folder)));
  }

  /** The meta for `agent` and `id`, or a blank one (cached once it is written). */
  private load(agent: string, id: string): SessionRecordMeta {
    const key = this.metaKey(id);
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    if (this.memory) return new SessionRecordMeta();
    const m = metaOf(parseJson(readTextOr(this.metaPath(agent, id), "")), namePart(id));
    if (m !== null) {
      this.cache.set(key, m);
      return m;
    }
    return new SessionRecordMeta();
  }

  private wrote(_agent: string, id: string, m: SessionRecordMeta): void {
    this.cache.set(this.metaKey(id), m);
    this.indexMeta(m);
    const fn = this.onChange;
    if (fn !== null) fn();
  }

  private note(text: string): void {
    if (this.onNote !== null) this.onNote(text);
  }

  private limitsPath(agent: string): string {
    return join(this.root, "limits", namePart(agent) + ".jsonl");
  }

  /** The changed reading as a limits line, or "" when it repeats the last one written. */
  private limitLine(agent: string, reading: Limits, at: number): string {
    const values = [String(reading.fiveHour.usedPercent), String(reading.fiveHour.resetsAt), String(reading.sevenDay.usedPercent), String(reading.sevenDay.resetsAt)];
    const signature = values.join(",");
    if (this.lastLimit.get(agent) === signature) return "";
    this.lastLimit.set(agent, signature);
    return objectText(
      ["v", "at", "fiveHour", "fiveHourResets", "week", "weekResets"],
      [JSON.stringify(JOURNAL_VERSION), JSON.stringify(at), values[0], values[1], values[2], values[3]],
    );
  }

  /**
   * Append the account's rate limits as `agent` just reported them, when they changed since the last
   * line (a save of the same reading writes nothing). A memory store keeps the latest few.
   */
  appendLimits(agent: string, reading: Limits): void {
    if (!this.lastLimit.has(agent)) {
      const known = this.limitsSince(agent, 0);
      if (known.length > 0) {
        const r = recordOf(parseJson(known[known.length - 1]));
        if (r !== null) this.lastLimit.set(agent, [num(r["fiveHour"], -1), num(r["fiveHourResets"], 0), num(r["week"], -1), num(r["weekResets"], 0)].join(","));
      }
    }
    const now = reading.updatedMs > 0 ? reading.updatedMs : Date.now();
    const line = this.limitLine(agent, reading, now);
    if (line.length === 0) return;
    if (this.memory) {
      let kept = this.memLimits.get(agent);
      if (kept === undefined) {
        kept = [];
        this.memLimits.set(agent, kept);
      }
      kept.push(line);
      if (kept.length > MEMORY_LIMITS) kept.splice(0, kept.length - MEMORY_LIMITS);
      return;
    }
    const path = this.limitsPath(agent);
    try {
      mkdirSync(join(this.root, "limits"), { recursive: true });
      appendFileSync(path, line + "\n");
    } catch (err) {
      this.note("cannot append " + path + ": " + errorMessage(err, "error"));
    }
  }

  /** The limits lines of `agent` at or after `sinceMs`, in order, as raw JSON text. */
  limitsSince(agent: string, sinceMs: number): string[] {
    const out: string[] = [];
    const memory = this.memLimits.get(agent);
    const text = memory !== undefined ? memory.join("") : this.memory ? "" : readTextOr(this.limitsPath(agent), "");
    for (const line of text.split("\n")) {
      if (line.length === 0) continue;
      const r = recordOf(parseJson(line));
      if (r === null) continue;
      if (num(r["at"], 0) >= sinceMs) out.push(line);
    }
    return out;
  }

  /** Append one event line, `{"v":1,"at":at,"kind":kind, ...fields}` (a field named v, at or kind is left out), making the folder when missing. A memory store keeps a bounded timeline instead. */
  event(agent: string, session: string, kind: string, at: number, fields: unknown): void {
    const keys: string[] = ["v", "at", "kind"];
    const values: string[] = [JSON.stringify(JOURNAL_VERSION), JSON.stringify(at), JSON.stringify(kind)];
    const f = recordOf(fields);
    if (f !== null)
      for (const key of Object.keys(f)) {
        // The line's own keys come first and stay its own.
        if (key === "v" || key === "at" || key === "kind") continue;
        const written = JSON.stringify(f[key]);
        keys.push(key);
        values.push(written === undefined ? "null" : written);
      }
    const line = objectText(keys, values) + "\n";
    if (this.memory) {
      const key = this.keyOf(agent, session);
      let kept = this.memEvents.get(key);
      if (kept === undefined) {
        kept = [];
        this.memEvents.set(key, kept);
      }
      kept.push(line);
      if (kept.length > MEMORY_EVENTS) kept.splice(0, kept.length - MEMORY_EVENTS);
      return;
    }
    const path = this.eventsPath(agent, session);
    try {
      mkdirSync(this.sessionDir(agent, session), { recursive: true });
      appendFileSync(path, line);
    } catch (err) {
      this.note("cannot append " + path + ": " + errorMessage(err, "error"));
    }
  }

  /** Append one transcript line, `{"v":1,"at":at,"events":events}` (the events themselves, as the agent plugin sent them), making the folder when missing. A memory store keeps it for this run. */
  transcriptEvents(agent: string, session: string, at: number, events: unknown): void {
    const list = JSON.stringify(events);
    const line = objectText(["v", "at", "events"], [JSON.stringify(JOURNAL_VERSION), JSON.stringify(at), list === undefined ? "[]" : list]) + "\n";
    if (this.memory) {
      const key = this.keyOf(agent, session);
      let kept = this.memTranscripts.get(key);
      if (kept === undefined) {
        kept = [];
        this.memTranscripts.set(key, kept);
      }
      kept.push(line);
      return;
    }
    const path = this.transcriptPath(agent, session);
    try {
      mkdirSync(this.sessionDir(agent, session), { recursive: true });
      appendFileSync(path, line);
    } catch (err) {
      this.note("cannot append " + path + ": " + errorMessage(err, "error"));
    }
  }

  /** The folder a read of session `id` means: `id` itself when it names a folder, else the record its agent session id names. */
  private resolveId(agent: string, id: string): string {
    if (id.length === 0 || this.memory) return this.resolveMemory(agent, id);
    if (existsSync(this.metaPath(agent, id))) return id;
    const m = this.findByAgentSession(agent, id);
    return m !== null ? m.id : id;
  }

  private resolveMemory(agent: string, id: string): string {
    if (id.length === 0 || !this.memory) return id;
    const m = this.findByAgentSession(agent, id);
    return m !== null ? m.id : id;
  }

  /** A session's transcript text, "" when it has none (or the store is a memory store that never saw it). */
  transcript(agent: string, id: string): string {
    const session = this.resolveId(agent, id);
    const memory = this.memTranscripts.get(this.keyOf(agent, session));
    if (memory !== undefined) return memory.join("");
    if (this.memory) return "";
    return readTextOr(this.transcriptPath(agent, session), "");
  }

  /** Whether session `id` has a transcript (a memory store's kept lines count). */
  hasTranscript(agent: string, id: string): boolean {
    const session = this.resolveId(agent, id);
    const memory = this.memTranscripts.get(this.keyOf(agent, session));
    if (memory !== undefined) return memory.length > 0;
    if (this.memory) return false;
    try {
      return statSync(this.transcriptPath(agent, session)).size > 0;
    } catch {
      return false;
    }
  }

  /** Keep a skill run as a `skill` event of its session, at its startedMs; a later line of its id replaces it. */
  saveSkillRun(agent: string, session: string, r: SkillRunRecord): void {
    const fields: unknown = {
      id: r.id,
      skill: r.skill,
      typed: r.typed,
      state: r.state,
      startedMs: r.startedMs,
      endedMs: r.endedMs,
      calls: r.calls,
    };
    this.event(agent, this.resolveId(agent, session), SKILL, r.startedMs, fields);
  }

  /**
   * A session's skill runs, the last line of each id. On disk the events file is read whole only the
   * first time and then when its size changes (another lightcode appended), so a repeated read of a
   * quiet session is a stat; a memory store reads its bounded timeline.
   */
  skillRuns(agent: string, id: string): SkillRunRecord[] {
    const session = this.resolveId(agent, id);
    if (this.memory) return [...skillRunsOf(this.memEvents.get(this.keyOf(agent, session)) ?? []).values()];
    const path = this.eventsPath(agent, session);
    let size = 0;
    try {
      size = statSync(path).size;
    } catch {
      size = 0;
    }
    const key = this.keyOf(agent, session);
    let hit = this.skillCache.get(key);
    if (hit === undefined || hit.size !== size) {
      const runs = skillRunsOf(size > 0 ? readTextOr(path, "").split("\n") : []);
      if (hit === undefined) {
        hit = new SkillCache();
        this.skillCache.set(key, hit);
      }
      hit.size = size;
      hit.runs = runs;
    }
    return [...hit.runs.values()];
  }

  /**
   * Write a session's meta: the journal's fields come from `m`, the session store's from the last
   * meta written (a fresh meta takes its own), so neither writer undoes the other.
   */
  meta(m: SessionRecordMeta): void {
    const kept = this.load(m.agent, m.id);
    const merged = new SessionRecordMeta();
    copyJournal(m, merged);
    if (merged.held.length === 0 && kept.held.length > 0) {
      merged.held = kept.held;
      merged.agentFromTurn = kept.agentFromTurn;
      merged.agentStartedMs = kept.agentStartedMs;
    }
    copyStore(kept.id.length > 0 || kept.agent.length > 0 ? kept : m, merged);
    merged.id = m.id;
    merged.agent = m.agent;
    if (merged.harness.length === 0) merged.harness = kept.harness;
    merged.agentSession = m.agentSession.length > 0 ? m.agentSession : kept.agentSession;
    this.writeMeta(merged);
  }

  /** A session store write: its fields come from `m`, the journal's from the last meta written. */
  writeStore(m: SessionRecordMeta): void {
    const kept = this.load(m.agent, m.id);
    const merged = new SessionRecordMeta();
    copyJournal(kept.id.length > 0 || kept.agent.length > 0 ? kept : m, merged);
    copyStore(m, merged);
    if (m.model.length === 0) merged.model = kept.model;
    merged.id = m.id;
    merged.agent = m.agent;
    merged.agentSession = m.agentSession.length > 0 ? m.agentSession : kept.agentSession;
    if (merged.project.length === 0) merged.project = m.project;
    if (merged.folder.length === 0) merged.folder = m.folder;
    if (merged.folders.length === 0) for (const f of m.folders) merged.folders.push(f);
    if (merged.state.length === 0) merged.state = IDLE;
    this.writeMeta(merged);
  }

  private writeMeta(m: SessionRecordMeta): void {
    if (this.memory) {
      this.wrote(m.agent, m.id, m);
      return;
    }
    const path = this.metaPath(m.agent, m.id);
    try {
      writeAtomic(path, JSON.stringify(m.toJson(), null, 2) + "\n");
      this.wrote(m.agent, m.id, m);
    } catch (err) {
      this.note("cannot write " + path + ": " + errorMessage(err, "error"));
    }
  }

  /**
   * The project `folder` belongs to, written when its project.json is missing or does not know the
   * folder yet. The written record keeps its createdMs and gains the folder; the answer has every
   * folder known.
   */
  project(folder: string): ProjectRecord {
    const real = realPath(folder);
    const cached = this.projectByFolder.get(real);
    if (cached !== undefined) return cached;
    const fresh = projectOf(folder, this.pathProjects);
    if (this.memory) {
      this.projectByFolder.set(real, fresh);
      return fresh;
    }
    const path = this.projectPath(fresh.id);
    let kept: ProjectRecord | null = null;
    if (existsSync(path)) kept = projectOfText(readTextOr(path, ""));
    if (kept === null) {
      try {
        writeAtomic(path, JSON.stringify(fresh.toJson(), null, 2) + "\n");
      } catch (err) {
        this.note("cannot write " + path + ": " + errorMessage(err, "error"));
      }
      this.projectByFolder.set(real, fresh);
      return fresh;
    }
    if (hasFolder(kept, fresh.folders[0])) {
      this.projectByFolder.set(real, kept);
      return kept;
    }
    kept.folders.push(fresh.folders[0]);
    try {
      writeAtomic(path, JSON.stringify(kept.toJson(), null, 2) + "\n");
    } catch (err) {
      this.note("cannot write " + path + ": " + errorMessage(err, "error"));
    }
    this.projectByFolder.set(real, kept);
    return kept;
  }

  /** A session's meta by lightcode id, or by the agent's session id when no folder has that name, or null. */
  readMeta(agent: string, id: string): SessionRecordMeta | null {
    const key = this.metaKey(id);
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    if (this.memory) return agent.length > 0 ? this.findByAgentSession(agent, id) : null;
    const m = metaOf(parseJson(readTextOr(this.metaPath(agent, id), "")), namePart(id));
    if (m !== null) {
      this.cache.set(key, m);
      return m;
    }
    return agent.length > 0 ? this.findByAgentSession(agent, id) : null;
  }

  /** The record whose agent named `agentSession`, or null; the index is read once, then follows each write. */
  findByAgentSession(agent: string, agentSession: string): SessionRecordMeta | null {
    if (agentSession.length === 0) return null;
    const key = this.agentKey(agent, agentSession);
    let hit = this.index().get(key);
    if (hit !== undefined) return hit;
    // Another lightcode may have written it since the index was built: read the store once more,
    // at most every few seconds, so a listing of sessions lightcode never recorded stays one read.
    const now = Date.now();
    if (now - this.indexedMs < REINDEX_MS) return null;
    this.agentIndex = null;
    hit = this.index().get(key);
    return hit !== undefined ? hit : null;
  }

  /** The journal's look at a session it is about to continue: its meta on disk, or null. */
  metaFor(agent: string, id: string): SessionRecordMeta | null {
    return this.readMeta(agent, id);
  }

  /**
   * The first time `folder` opens: its old `.lightcode/sessions.jsonl` rows and
   * `.lightcode/sessions/<id>.json` files become metas (skipping sessions already recorded), its old
   * `.lightcode/skills.jsonl` rows become `skill` events of their sessions, and its old
   * `.lightcode/history.jsonl` joins the project's. A marker under records/imported/ makes each part
   * happen once (the skill import has its own, so a folder imported before it still gains the runs);
   * the old files stay where they are.
   */
  importFolder(folder: string, project: ProjectRecord): void {
    if (this.memory) return;
    const real = realPath(folder);
    const marker = this.markerPath(folder);
    if (!existsSync(marker)) {
      this.importSessions(join(folder, identity.projectFolder, "sessions.jsonl"), project, real, false);
      const dir = join(folder, identity.projectFolder, "sessions");
      if (existsSync(dir)) {
        let names: string[] = [];
        try {
          names = readdirSync(dir).sort();
        } catch {
          names = [];
        }
        for (const name of names) {
          if (!name.endsWith(".json")) continue;
          this.importSessions(join(dir, name), project, real, true);
        }
      }
      const oldHistory = join(folder, identity.projectFolder, "history.jsonl");
      if (existsSync(oldHistory)) {
        const target = join(this.historyPath(project.id), "history.jsonl");
        try {
          mkdirSync(this.historyPath(project.id), { recursive: true });
          appendFileSync(target, readFileSync(oldHistory, "utf8"));
        } catch (err) {
          this.note("cannot import " + oldHistory + ": " + errorMessage(err, "error"));
        }
      }
      this.writeMarker(marker, real);
    }
    const skillsMarker = marker + ".skills";
    if (!existsSync(skillsMarker)) {
      this.importSkills(join(folder, identity.projectFolder, "skills.jsonl"));
      this.writeMarker(skillsMarker, real);
    }
  }

  private writeMarker(path: string, real: string): void {
    try {
      mkdirSync(join(this.root, "imported"), { recursive: true });
      writeAtomic(path, real + "\n");
    } catch (err) {
      this.note("cannot write " + path + ": " + errorMessage(err, "error"));
    }
  }

  /** The sessions in `path` (one row per line, or one record when `single`) as metas, skipping ids already recorded. */
  private importSessions(path: string, project: ProjectRecord, real: string, single: boolean): void {
    if (!existsSync(path)) return;
    let text = "";
    try {
      text = readFileSync(path, "utf8");
    } catch {
      return;
    }
    const lines = single ? [text] : text.split("\n");
    for (const line of lines) {
      if (line.trim().length === 0) continue;
      const r = recordOf(parseJson(line));
      if (r === null) continue;
      const id = str(r["id"]);
      if (id.length === 0) continue;
      const agent = agentId(str(r["agent"]).length > 0 ? str(r["agent"]) : "claude");
      if (this.readMeta(agent, id) !== null) continue;
      const m = new SessionRecordMeta();
      m.id = id;
      m.agent = agent;
      m.agentSession = id;
      m.project = project.id;
      m.folder = real;
      m.folders.push(real);
      m.title = str(r["title"]);
      m.titleBy = str(r["titleBy"]);
      m.model = str(r["model"]);
      m.effort = str(r["effort"]);
      m.contextWindow = num(r["contextWindow"], 0);
      m.baseCommit = str(r["baseCommit"]);
      m.file = str(r["file"]);
      m.startedMs = num(r["createdMs"], Date.now());
      m.updatedMs = num(r["updatedMs"], m.startedMs);
      m.costUsd = num(r["costUsd"], 0);
      m.thinking = num(r["thinkingTokens"], 0);
      m.state = IDLE;
      this.writeMeta(m);
    }
  }

  /** The skill runs in an old `.lightcode/skills.jsonl` become `skill` events of their sessions. */
  private importSkills(path: string): void {
    if (!existsSync(path)) return;
    let text = "";
    try {
      text = readFileSync(path, "utf8");
    } catch {
      return;
    }
    for (const line of text.split("\n")) {
      if (line.trim().length === 0) continue;
      const r = recordOf(parseJson(line));
      if (r === null) continue;
      const id = str(r["id"]);
      const session = str(r["session"]);
      const skill = str(r["skill"]);
      if (id.length === 0 || session.length === 0 || skill.length === 0) continue;
      const run = new SkillRunRecord();
      run.id = id;
      run.skill = skill;
      run.typed = r["typed"] === true;
      run.state = str(r["state"]);
      run.startedMs = num(r["startedMs"], 0);
      run.endedMs = num(r["endedMs"], 0);
      run.calls = num(r["calls"], 0);
      this.saveSkillRun(agentId(str(r["agent"]).length > 0 ? str(r["agent"]) : "claude"), session, run);
    }
  }

  /** The project's history folder (its history.jsonl goes inside): `<root>/projects/<id>`. */
  historyPath(project: string): string {
    return join(this.root, "projects", namePart(project));
  }

  /** Every session's meta, newest updatedMs first; a meta that does not parse is skipped. */
  sessions(): SessionRecordMeta[] {
    const out: SessionRecordMeta[] = [];
    if (this.memory) {
      for (const m of this.cache.values()) if (m.id.length > 0) out.push(m);
    } else {
      let names: string[] = [];
      try {
        names = readdirSync(join(this.root, "sessions"));
      } catch {
        names = [];
      }
      for (const name of names) {
        const m = metaOf(parseJson(readTextOr(join(this.root, "sessions", name, "meta.json"), "")), name);
        if (m !== null) out.push(m);
      }
    }
    out.sort((a: SessionRecordMeta, b: SessionRecordMeta): number => {
      if (a.updatedMs !== b.updatedMs) return b.updatedMs - a.updatedMs;
      if (a.agent !== b.agent) return a.agent < b.agent ? -1 : 1;
      if (a.id !== b.id) return a.id < b.id ? -1 : 1;
      return 0;
    });
    return out;
  }

  /** The sessions whose project is `project`, newest updatedMs first. */
  sessionsOf(project: string): SessionRecordMeta[] {
    const out: SessionRecordMeta[] = [];
    for (const m of this.sessions()) if (m.project === project) out.push(m);
    return out;
  }

  /** The sessions of `folder`: those naming it in their folders, and those of its project. */
  sessionsOfFolder(folder: string): SessionRecordMeta[] {
    const real = realPath(folder);
    const project = this.project(folder).id;
    const out: SessionRecordMeta[] = [];
    for (const m of this.sessions()) if (hasString(m.folders, real) || m.project === project) out.push(m);
    return out;
  }

  /** Session `id` (a lightcode id, or an agent session id) in `folder`'s project or folders, or null. */
  findSession(id: string, folder: string): SessionRecordMeta | null {
    if (id.length === 0) return null;
    const real = realPath(folder);
    const project = this.project(folder).id;
    const direct = this.readMeta("", id);
    if (direct !== null && direct.id === id && (hasString(direct.folders, real) || direct.project === project)) return direct;
    for (const m of this.index().values()) {
      if (!this.holdsAgentSession(m, id)) continue;
      if (hasString(m.folders, real) || m.project === project) return m;
    }
    return null;
  }

  /** Whether `m`'s current or any held agent session id is `agentSession`. */
  private holdsAgentSession(m: SessionRecordMeta, agentSession: string): boolean {
    if (m.agentSession === agentSession) return true;
    for (const h of m.held) if (h.session === agentSession) return true;
    return false;
  }

  /** Every project.json under the store, by name then id; a memory store has none. */
  projects(): ProjectRecord[] {
    const none: ProjectRecord[] = [];
    if (this.memory) return none;
    const out: ProjectRecord[] = [];
    let names: string[] = [];
    try {
      names = readdirSync(join(this.root, "projects"));
    } catch {
      names = [];
    }
    for (const name of names) {
      const p = projectOfText(readTextOr(join(this.root, "projects", name, "project.json"), ""));
      if (p !== null) out.push(p);
    }
    out.sort((a: ProjectRecord, b: ProjectRecord): number => {
      if (a.name !== b.name) return a.name < b.name ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return out;
  }

  /** The latest revision of each task of `project`, oldest createdMs first; a line that does not parse is skipped. */
  tasks(project: string): TaskRecord[] {
    const none: TaskRecord[] = [];
    if (this.memory) return none;
    return this.tasksAt(join(this.root, "projects", namePart(project)));
  }

  /** Every revision of task `id` of `project`, in the order the file keeps them. */
  taskHistory(project: string, id: string): TaskRecord[] {
    const out: TaskRecord[] = [];
    if (this.memory) return out;
    for (const line of readTextOr(this.tasksPath(project), "").split("\n")) {
      if (line.trim().length === 0) continue;
      const r = recordOf(parseJson(line));
      if (r === null) continue;
      const t = taskOf(r);
      if (t.id === id) out.push(t);
    }
    return out;
  }

  /** The latest revision of each task across every project, oldest createdMs first. */
  allTasks(): TaskRecord[] {
    const none: TaskRecord[] = [];
    if (this.memory) return none;
    const out: TaskRecord[] = [];
    let names: string[] = [];
    try {
      names = readdirSync(join(this.root, "projects"));
    } catch {
      names = [];
    }
    for (const name of names) {
      const tasks = this.tasksAt(join(this.root, "projects", name));
      for (const t of tasks) out.push(t);
    }
    out.sort((a: TaskRecord, b: TaskRecord): number => {
      if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
      if (a.project !== b.project) return a.project < b.project ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return out;
  }

  private tasksAt(dir: string): TaskRecord[] {
    const byId = new Map<string, TaskRecord>();
    for (const line of readTextOr(join(dir, "tasks.jsonl"), "").split("\n")) {
      if (line.trim().length === 0) continue;
      const r = recordOf(parseJson(line));
      if (r === null) continue;
      const t = taskOf(r);
      if (t.id.length === 0) continue;
      byId.set(t.id, t);
    }
    const out: TaskRecord[] = [...byId.values()];
    out.sort((a: TaskRecord, b: TaskRecord): number => {
      if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return out;
  }

  /** The raw event lines at or after `sinceMs`, in order. */
  events(agent: string, id: string, sinceMs: number): string[] {
    const out: string[] = [];
    const session = this.resolveId(agent, id);
    const memory = this.memEvents.get(this.keyOf(agent, session));
    const text = memory !== undefined ? memory.join("") : this.memory ? "" : readTextOr(this.eventsPath(agent, session), "");
    for (const line of text.split("\n")) {
      if (line.length === 0) continue;
      const r = recordOf(parseJson(line));
      if (r === null) continue;
      if (num(r["at"], 0) >= sinceMs) out.push(line);
    }
    return out;
  }
}
