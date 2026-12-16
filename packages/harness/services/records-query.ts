// Queries over a records store (ASSISTANT.md, Records): the listing, a session's timeline, cost and
// token totals grouped a few ways, and turn outcomes. Every query reads events through
// `records.events`, parses each line only long enough to read it into a class, and answers classes
// (never interfaces in arrays). Times are epoch ms; a `since` of 0 means everything.
import { num, parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { agentId } from "../conversation/agent-id.ts";
import { TASK_STATES, TURN_END, sessionKeyOf } from "../conversation/journal-types.ts";
import type { SessionRecordMeta, TaskRecord } from "../conversation/journal-types.ts";
import type { Records } from "./records.ts";

/** What `listSessions` keeps: every field that is set must match, `sinceMs` cuts on updatedMs. */
export class SessionFilter {
  project = "";
  folder = "";
  state = "";
  agent = "";
  sinceMs = 0;
}

/** What `listTasks` keeps: every field that is set must match, `sinceMs` cuts on updatedMs. */
export class TaskFilter {
  project = "";
  state = "";
  /** A session key (`<agent>-<id>`) the task's sessions must include. */
  session = "";
  /** A kind ("deadline", "question", ...) and source (harness or plugin) the task must have. */
  kind = "";
  source = "";
  sinceMs = 0;
}

/** One event of a session's timeline: when, what kind, and the raw line as written. */
export class TimelineEvent {
  at = 0;
  kind = "";
  line = "";
}

/** One row of `costBy`: the key, the sessions and turns under it, and their sums from turn.end. */
export class CostRow {
  key = "";
  sessions = 0;
  turns = 0;
  costUsd = 0;
  tokensIn = 0;
  tokensOut = 0;
  cacheRead = 0;
  cacheWrite = 0;
  thinking = 0;
  /** The sessions already counted in `sessions`, so each counts once. */
  seen: string[] = [];
}

/** How many turns ended with one outcome. */
export class OutcomeCount {
  outcome = "";
  turns = 0;
}

/** A turn that did not end ok, as `outcomes` lists it. */
export class OutcomeTurn {
  session = "";
  at = 0;
  outcome = "";
  reason = "";
}

/** The answer of `outcomes`: every outcome's count, and the latest turns that did not end ok. */
export class OutcomesReport {
  counts: OutcomeCount[] = [];
  recent: OutcomeTurn[] = [];
}

/** How many of a project's tasks are in one state. */
export class TaskCount {
  state = "";
  tasks = 0;
}

/** A project as `listProjects` answers it, read from projects/<id>/project.json. */
export class ProjectInfo {
  id = "";
  name = "";
  rootCommit = "";
  folders: string[] = [];
  createdMs = 0;
  /** One entry per TASK_STATES entry, in that order. */
  taskCounts: TaskCount[] = [];
}

/** The most recent non-ok turns `outcomes` answers. */
export const RECENT_OUTCOMES = 5;

const OUTCOMES: string[] = ["ok", "error", "interrupted", "limit"];

const hasString = (values: string[], value: string): boolean => {
  for (const v of values) if (v === value) return true;
  return false;
};

const hasFolder = (m: SessionRecordMeta, folder: string): boolean => {
  for (const f of m.folders) if (f === folder) return true;
  return false;
};

const pad2 = (n: number): string => (n < 10 ? "0" + String(n) : String(n));

/** The local calendar day of `at`, as YYYY-MM-DD. */
const dayOf = (at: number): string => {
  const d = new Date(at);
  return String(d.getFullYear()) + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
};

/** A turn.end line's fields, read while the line is parsed. */
class TurnEnd {
  at = 0;
  costUsd = 0;
  tokensIn = 0;
  tokensOut = 0;
  cacheRead = 0;
  cacheWrite = 0;
  thinking = 0;
  outcome = "";
  reason = "";
}

const turnOf = (r: Record<string, unknown>): TurnEnd => {
  const t = new TurnEnd();
  t.at = num(r["at"], 0);
  t.costUsd = num(r["costUsd"], 0);
  t.tokensIn = num(r["tokensIn"], 0);
  t.tokensOut = num(r["tokensOut"], 0);
  t.cacheRead = num(r["cacheRead"], 0);
  t.cacheWrite = num(r["cacheWrite"], 0);
  t.thinking = num(r["thinking"], 0);
  t.outcome = str(r["outcome"]);
  t.reason = str(r["reason"]);
  return t;
};

const rowFor = (rows: CostRow[], key: string): CostRow => {
  for (const row of rows) if (row.key === key) return row;
  const row = new CostRow();
  row.key = key;
  rows.push(row);
  return row;
};

const addTurn = (row: CostRow, session: string, t: TurnEnd): void => {
  row.turns += 1;
  row.costUsd += t.costUsd;
  row.tokensIn += t.tokensIn;
  row.tokensOut += t.tokensOut;
  row.cacheRead += t.cacheRead;
  row.cacheWrite += t.cacheWrite;
  row.thinking += t.thinking;
  if (!hasString(row.seen, session)) {
    row.seen.push(session);
    row.sessions = row.seen.length;
  }
};

const keyOf = (m: SessionRecordMeta, by: string, t: TurnEnd): string => {
  const session = sessionKeyOf(m);
  if (by === "session") return session;
  if (by === "day") return dayOf(t.at);
  return m.project;
};

/** The sessions matching `filter`, newest updatedMs first (records.sessions' order). */
export const listSessions = (records: Records, filter: SessionFilter): SessionRecordMeta[] => {
  const out: SessionRecordMeta[] = [];
  const wantAgent = filter.agent.length > 0 ? agentId(filter.agent) : "";
  for (const m of records.sessions()) {
    if (filter.project !== "" && m.project !== filter.project) continue;
    if (filter.state !== "" && m.state !== filter.state) continue;
    if (wantAgent !== "" && m.agent !== wantAgent) continue;
    if (filter.folder !== "" && !hasFolder(m, filter.folder)) continue;
    if (filter.sinceMs > 0 && m.updatedMs < filter.sinceMs) continue;
    out.push(m);
  }
  return out;
};

/** The tasks matching `filter`, oldest createdMs first (records' task order). */
export const listTasks = (records: Records, filter: TaskFilter): TaskRecord[] => {
  const out: TaskRecord[] = [];
  const tasks = filter.project !== "" ? records.tasks(filter.project) : records.allTasks();
  for (const t of tasks) {
    if (filter.project !== "" && t.project !== filter.project) continue;
    if (filter.state !== "" && t.state !== filter.state) continue;
    if (filter.session !== "" && !hasString(t.sessions, filter.session)) continue;
    if (filter.kind !== "" && t.kind !== filter.kind) continue;
    if (filter.source !== "" && t.source !== filter.source) continue;
    if (filter.sinceMs > 0 && t.updatedMs < filter.sinceMs) continue;
    out.push(t);
  }
  return out;
};

/** The session's events in order, each with when, its kind and the raw line. */
export const sessionTimeline = (records: Records, agent: string, id: string): TimelineEvent[] => {
  const out: TimelineEvent[] = [];
  for (const line of records.events(agent, id, 0)) {
    const r = recordOf(parseJson(line));
    if (r === null) continue;
    const e = new TimelineEvent();
    e.at = num(r["at"], 0);
    e.kind = str(r["kind"]);
    e.line = line;
    out.push(e);
  }
  return out;
};

/** The turns at or after `since`, summed into rows keyed by project, local day or session. */
export const costBy = (records: Records, by: string, since: number): CostRow[] => {
  const rows: CostRow[] = [];
  for (const m of records.sessions()) {
    const session = sessionKeyOf(m);
    for (const line of records.events(m.agent, m.id, since)) {
      const r = recordOf(parseJson(line));
      if (r === null || str(r["kind"]) !== TURN_END) continue;
      const t = turnOf(r);
      addTurn(rowFor(rows, keyOf(m, by, t)), session, t);
    }
  }
  rows.sort((a: CostRow, b: CostRow): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return rows;
};

/** Every outcome's turn count, and the latest non-ok turns, at or after `since`. */
export const outcomes = (records: Records, since: number, project: string): OutcomesReport => {
  const report = new OutcomesReport();
  for (const outcome of OUTCOMES) {
    const count = new OutcomeCount();
    count.outcome = outcome;
    report.counts.push(count);
  }
  for (const m of records.sessions()) {
    if (project !== "" && m.project !== project) continue;
    const session = sessionKeyOf(m);
    for (const line of records.events(m.agent, m.id, since)) {
      const r = recordOf(parseJson(line));
      if (r === null || str(r["kind"]) !== TURN_END) continue;
      const t = turnOf(r);
      for (const count of report.counts) if (count.outcome === t.outcome) count.turns += 1;
      if (t.outcome !== "ok" && t.outcome !== "") {
        const turn = new OutcomeTurn();
        turn.session = session;
        turn.at = t.at;
        turn.outcome = t.outcome;
        turn.reason = t.reason;
        report.recent.push(turn);
      }
    }
  }
  report.recent.sort((a: OutcomeTurn, b: OutcomeTurn): number => {
    if (a.at !== b.at) return b.at - a.at;
    return a.session < b.session ? -1 : a.session > b.session ? 1 : 0;
  });
  if (report.recent.length > RECENT_OUTCOMES) {
    const kept: OutcomeTurn[] = [];
    for (let i = 0; i < RECENT_OUTCOMES; i++) kept.push(report.recent[i]);
    report.recent = kept;
  }
  return report;
};

/** Every project.json under the store, by name then id, with its tasks counted by state. */
export const listProjects = (records: Records): ProjectInfo[] => {
  const out: ProjectInfo[] = [];
  for (const rec of records.projects()) {
    const p = new ProjectInfo();
    p.id = rec.id;
    p.name = rec.name;
    p.rootCommit = rec.rootCommit;
    for (const f of rec.folders) p.folders.push(f);
    p.createdMs = rec.createdMs;
    const tasks = records.tasks(rec.id);
    for (const state of TASK_STATES) {
      const count = new TaskCount();
      count.state = state;
      for (const t of tasks) if (t.state === state) count.tasks += 1;
      p.taskCounts.push(count);
    }
    out.push(p);
  }
  out.sort((a: ProjectInfo, b: ProjectInfo): number => {
    if (a.name !== b.name) return a.name < b.name ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return out;
};
