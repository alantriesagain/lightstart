// The folder's session records (the conversation's SessionStore), answered from the records store
// (src/services/records.ts): one meta per session, the journal's fields and the session store's
// merged into it. A store with no root keeps them in memory for this run, so the journal, the status
// and a resume follow the same path with records off. The session rows a view follows are refreshed
// from the metas as they land. A skill's runs are `skill` events of the folder's sessions, summed
// per skill across its project.
import { realPath } from "@lightstart/lib/fs.ts";
import { Limits, SessionMeta, SessionStore } from "../conversation/session-store.ts";
import { IDLE, SessionRecordMeta } from "../conversation/journal-types.ts";
import { SessionsRow, SkillsRow } from "./rows.ts";
import { Records, SkillRunRecord } from "./records.ts";
import { Store } from "./store.ts";

/** A skill's runs across the folder's sessions. */
export class SkillUsage {
  readonly name: string;
  runs = 0;
  typed = 0;
  failed = 0;
  lastMs = 0;

  constructor(name: string) {
    this.name = name;
  }
}

/** A signal the records write their rows into (the session controller's). */
export interface RowSignal<T> {
  value: readonly T[];
}

const sessionOf = (m: SessionRecordMeta): SessionMeta => {
  const s = new SessionMeta();
  s.id = m.agentSession.length > 0 ? m.agentSession : m.id;
  s.recordId = m.id;
  s.folder = m.folder;
  for (const f of m.folders) s.folders.push(f);
  s.title = m.title;
  s.titleBy = m.titleBy;
  s.createdMs = m.startedMs;
  s.updatedMs = m.updatedMs;
  s.costUsd = m.costUsd;
  s.thinkingTokens = m.thinking;
  s.model = m.model;
  s.effort = m.effort;
  s.contextWindow = m.contextWindow;
  s.baseCommit = m.baseCommit;
  s.file = m.file;
  s.agent = m.agent;
  return s;
};

const rowOf = (m: SessionMeta): SessionsRow => new SessionsRow(m.id, m.title, m.titleBy, m.createdMs, m.updatedMs, m.costUsd, m.thinkingTokens, m.model, m.effort, m.contextWindow, m.baseCommit, m.file, m.agent);

export class SessionRecords extends SessionStore {
  /** lightcode's store (null with --ephemeral). */
  readonly store: Store | null;
  /** The records store, on disk or this run's memory. */
  readonly records: Records;
  /** The folder whose records these are ("" before one opens). */
  folder = "";
  onNote: ((text: string) => void) | null = null;
  private following: (() => void) | null = null;
  /** Records written and not yet landed in the store's last meta (answered from here meanwhile). */
  private readonly pending = new Map<string, SessionMeta>();
  private readonly rowSink: RowSignal<SessionsRow>;
  private readonly skillRowSink: RowSignal<SkillsRow>;

  constructor(store: Store | null, records: Records, sessions: RowSignal<SessionsRow>, skills: RowSignal<SkillsRow>) {
    super();
    this.store = store;
    this.records = records;
    this.rowSink = sessions;
    this.skillRowSink = skills;
  }

  /** The records of `folder`: the records store's (its project and old files imported before). */
  async open(folder: string): Promise<void> {
    await this.close();
    this.folder = folder;
    const records = this.records;
    records.onChange = () => this.refreshRows();
    this.following = () => {
      records.onChange = null;
    };
    this.refreshRows();
  }

  /** Keep run `r` of a skill as its session's `skill` event (a later line of its id replaces it). */
  saveSkillRun(r: SkillsRow): void {
    const run = new SkillRunRecord();
    run.id = r.id;
    run.skill = r.skill;
    run.typed = r.typed;
    run.state = r.state;
    run.startedMs = r.startedMs;
    run.endedMs = r.endedMs;
    run.calls = r.calls;
    this.records.saveSkillRun(r.agent, r.session, run);
  }

  /** Each skill's runs in the folder's project, summed: how many, how many typed and failed, the last. */
  skillUsage(): SkillUsage[] {
    const project = this.records.project(this.folder).id;
    const byId = new Map<string, SkillRunRecord>();
    for (const m of this.records.sessionsOf(project))
      for (const r of this.records.skillRuns(m.agent, m.id)) byId.set(m.agent + "\u0000" + m.id + "\u0000" + r.id, r);
    const out = new Map<string, SkillUsage>();
    for (const r of byId.values()) {
      let u = out.get(r.skill);
      if (u === undefined) {
        u = new SkillUsage(r.skill);
        out.set(r.skill, u);
      }
      u.runs++;
      if (r.typed) u.typed++;
      if (r.state === "failed") u.failed++;
      if (r.startedMs > u.lastMs) u.lastMs = r.startedMs;
    }
    return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /** The records as a whole, newest first. */
  all(): SessionMeta[] {
    const out: SessionMeta[] = [];
    for (const m of this.records.sessionsOfFolder(this.folder)) out.push(sessionOf(m));
    return out;
  }

  /** The folder's recorded sessions, for every agent, newest first. */
  sessionsOfFolder(folder: string): SessionRecordMeta[] {
    return this.records.sessionsOfFolder(folder);
  }

  /** Whether session `id` has a transcript lightcode can draw. */
  hasTranscript(agent: string, id: string): boolean {
    return this.records.hasTranscript(agent, id);
  }

  override session(id: string, folder: string): SessionMeta | null {
    if (id.length === 0) return null;
    const waiting = this.pending.get(id);
    if (waiting !== undefined) return waiting;
    const m = this.records.findSession(id, folder);
    return m !== null ? sessionOf(m) : null;
  }

  override sessionOrNew(id: string, folder: string): SessionMeta {
    const found = this.session(id, folder);
    if (found !== null) return found;
    const m = new SessionMeta();
    m.id = id;
    m.recordId = id;
    m.folder = folder;
    m.createdMs = Date.now();
    this.pending.set(id, m);
    return m;
  }

  override transcript(id: string, folder: string): string {
    const m = this.records.findSession(id, folder);
    return m !== null ? this.records.transcript(m.agent, m.id) : "";
  }

  override saveSession(m: SessionMeta): void {
    m.updatedMs = Date.now();
    m.createdMs = m.createdMs > 0 ? m.createdMs : m.updatedMs;
    const id = m.id;
    const records = this.records;
    const project = records.project(m.folder);
    const real = realPath(m.folder);
    const sm = new SessionRecordMeta();
    sm.id = m.recordId.length > 0 ? m.recordId : id;
    sm.agent = m.agent;
    sm.agentSession = id;
    sm.project = project.id;
    sm.folder = real;
    sm.folders.push(real);
    sm.title = m.title;
    sm.titleBy = m.titleBy;
    sm.model = m.model;
    sm.effort = m.effort;
    sm.contextWindow = m.contextWindow;
    sm.baseCommit = m.baseCommit;
    sm.file = m.file;
    sm.startedMs = m.createdMs;
    sm.updatedMs = m.updatedMs;
    sm.state = IDLE;
    records.writeStore(sm);
    this.pending.delete(id);
    this.refreshRows();
  }

  override limits(agent: string): Limits {
    return this.store !== null ? this.store.limits(agent) : new Limits();
  }

  /** Every save landed (the store writes metafiles whole as they are asked). */
  settled(): Promise<void> {
    return Promise.resolve();
  }

  async close(): Promise<void> {
    const following = this.following;
    if (following !== null) following();
    this.following = null;
    this.pending.clear();
    const none: SessionsRow[] = [];
    this.rowSink.value = none;
    const noSkills: SkillsRow[] = [];
    this.skillRowSink.value = noSkills;
  }

  private refreshRows(): void {
    const out: SessionsRow[] = [];
    for (const m of this.records.sessionsOfFolder(this.folder)) out.push(rowOf(sessionOf(m)));
    this.rowSink.value = out;
  }
}
