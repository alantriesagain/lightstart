// The plugin API's `records` calls, answered for the runtime (runtime.ts dispatches by namespace):
// notes the agent or the user adds to the conversation's journal (src/conversation/journal.ts), and
// queries over the records store (src/services/records.ts, src/services/records-query.ts): the
// sessions, one session's timeline, cost, outcomes, projects, tasks, a folder's project and the
// guide. The store is the session's records (a test or --ephemeral keeps them in memory); without
// one every list is empty. Answers are JSON text with at most a few hundred rows or events, so a
// query over a large store stays a few hundred KB.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { num, recordOf } from "@lightstart/lib/json.ts";
import { agentId } from "../conversation/agent-id.ts";
import { TASK_STATES, sessionKeyOf } from "../conversation/journal-types.ts";
import { SubagentRunReport } from "../conversation/journal.ts";
import type { SessionRecordMeta, TaskRecord } from "../conversation/journal-types.ts";
import type { Records } from "../services/records.ts";
import { CostRow, ProjectInfo, SessionFilter, TaskFilter, TaskCount, costBy, listProjects, listSessions, listTasks, outcomes } from "../services/records-query.ts";
import { str, answer, answerText, json, listText, objectText } from "./values.ts";

/** The tags a note may take: the five the agent writes and the one the user's /note writes. */
const TAGS = ["decision", "finding", "outcome", "blocker", "remember", "user"];

/** A note's text is kept to this many characters. */
const NOTE_MAX = 2000;

/** How many rows a list call answers at most. */
const LISTS_MAX = 200;
/** How many events `session` answers at most, and how many it answers when no limit is given. */
const EVENTS_MAX = 200;
const EVENTS_DEFAULT = 100;

const sessionKey = (m: SessionRecordMeta): string => sessionKeyOf(m);

const sessionText = (m: SessionRecordMeta): string =>
  objectText(
    ["key", "id", "agent", "harness", "project", "folder", "folders", "title", "state", "task", "summary", "startedMs", "updatedMs", "turns", "costUsd", "tokensIn", "tokensOut", "outcome", "reason", "model", "transcript"],
    [
      json(sessionKey(m)),
      json(m.id),
      json(m.agent),
      json(m.harness),
      json(m.project),
      json(m.folder),
      json(m.folders),
      json(m.title),
      json(m.state),
      json(m.task),
      json(m.summary),
      String(m.startedMs),
      String(m.updatedMs),
      String(m.turns),
      String(m.costUsd),
      String(m.tokensIn),
      String(m.tokensOut),
      json(m.outcome),
      json(m.reason),
      json(m.model),
      json(m.transcript),
    ],
  );

const projectText = (p: ProjectInfo): string => {
  const tasks: string[] = [];
  for (const count of p.taskCounts) tasks.push(objectText(["state", "tasks"], [json(count.state), String(count.tasks)]));
  return objectText(["id", "name", "rootCommit", "folders", "tasks"], [json(p.id), json(p.name), json(p.rootCommit), json(p.folders), listText(tasks)]);
};

const projectInfo = (records: Records, p: ProjectInfo): ProjectInfo => {
  for (const known of listProjects(records)) if (known.id === p.id) return known;
  return p;
};

const taskText = (t: TaskRecord): string =>
  objectText(
    ["id", "rev", "project", "title", "state", "sessions", "by", "note", "due", "hasTime", "kind", "link", "source", "createdMs", "updatedMs"],
    [
      json(t.id),
      String(t.rev),
      json(t.project),
      json(t.title),
      json(t.state),
      json(t.sessions),
      json(t.by),
      json(t.note),
      String(t.due),
      String(t.hasTime),
      json(t.kind),
      json(t.link),
      json(t.source),
      String(t.createdMs),
      String(t.updatedMs),
    ],
  );

const costText = (row: CostRow): string =>
  objectText(
    ["key", "sessions", "turns", "costUsd", "tokensIn", "tokensOut", "cacheRead", "cacheWrite", "thinking"],
    [json(row.key), String(row.sessions), String(row.turns), String(row.costUsd), String(row.tokensIn), String(row.tokensOut), String(row.cacheRead), String(row.cacheWrite), String(row.thinking)],
  );

/** One event as `{ at, kind, fields }`, its fields everything in the line but v, at and kind; null for a line that does not parse. */
const eventText = (line: string): string | null => {
  let value: unknown = null;
  try {
    value = JSON.parse(line) as unknown;
  } catch {
    return null;
  }
  const r = recordOf(value);
  if (r === null) return null;
  const keys: string[] = [];
  const values: string[] = [];
  for (const key of Object.keys(r)) {
    if (key === "v" || key === "at" || key === "kind") continue;
    const written = JSON.stringify(r[key]);
    keys.push(key);
    values.push(written === undefined ? "null" : written);
  }
  const fields = objectText(keys, values);
  return objectText(["at", "kind", "fields"], [String(num(r["at"], 0)), json(str(r["kind"])), fields]);
};

const recordsOf = (rt: JsRuntime): Records | null => {
  const kept = rt.host.session.records;
  return kept !== null ? kept.records : null;
};

/** The filter a `sessions` or `tasks` call passed, its fields read as they are set. */
const filterOf = (value: unknown): Record<string, unknown> | null => recordOf(value);

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerRecords = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  switch (name) {
    case "records.note": {
      const journal = rt.host.conversation.journal;
      if (journal === null) return answer(false);
      const tag = str(a[0]);
      if (!TAGS.includes(tag)) return answer(false);
      const text = str(a[1]).trim().slice(0, NOTE_MAX);
      if (text.length === 0) return answer(false);
      journal.note(tag, text, str(a[2]) === "user" ? "user" : "agent");
      return answer(true);
    }
    case "records.subagentRun": {
      const journal = rt.host.conversation.journal;
      if (journal === null) return answer(false);
      const r = recordOf(a[0]);
      if (r === null) return answer(false);
      const run = new SubagentRunReport();
      run.id = str(r["id"]);
      run.agent = agentId(str(r["agent"]));
      run.model = str(r["model"]);
      run.description = str(r["description"]);
      run.ms = Math.max(0, num(r["ms"], 0));
      run.costUsd = Math.max(0, num(r["costUsd"], 0));
      run.tokensIn = Math.max(0, num(r["tokensIn"], 0));
      run.tokensOut = Math.max(0, num(r["tokensOut"], 0));
      run.cacheRead = Math.max(0, num(r["cacheRead"], 0));
      run.cacheWrite = Math.max(0, num(r["cacheWrite"], 0));
      run.outcome = str(r["outcome"]);
      journal.subagentRun(run);
      return answer(true);
    }
    case "records.sessions": {
      const records = recordsOf(rt);
      if (records === null) return answerText("[]");
      const r = filterOf(a[0]);
      const filter = new SessionFilter();
      if (r !== null) {
        filter.project = str(r["project"]);
        filter.folder = str(r["folder"]);
        filter.state = str(r["state"]);
        filter.agent = agentId(str(r["agent"]));
        filter.sinceMs = num(r["since"], 0);
      }
      const out: string[] = [];
      for (const m of listSessions(records, filter)) {
        if (out.length >= LISTS_MAX) break;
        out.push(sessionText(m));
      }
      return answerText(listText(out));
    }
    case "records.session": {
      const records = recordsOf(rt);
      if (records === null) return answer(null);
      const key = str(a[0]);
      let found: SessionRecordMeta | null = null;
      for (const m of records.sessions())
        if (sessionKey(m) === key) {
          found = m;
          break;
        }
      if (found === null) return answer(null);
      const since = num(a[1], 0);
      let limit = num(a[2], EVENTS_DEFAULT);
      if (limit < 1) limit = EVENTS_DEFAULT;
      if (limit > EVENTS_MAX) limit = EVENTS_MAX;
      const lines = records.events(found.agent, found.id, since);
      const start = lines.length > limit ? lines.length - limit : 0;
      const events: string[] = [];
      for (let i = start; i < lines.length; i++) {
        const event = eventText(lines[i]);
        if (event !== null) events.push(event);
      }
      return answerText(objectText(["meta", "events"], [sessionText(found), listText(events)]));
    }
    case "records.cost": {
      const records = recordsOf(rt);
      if (records === null) return answerText("[]");
      const by = str(a[0]) === "day" || str(a[0]) === "session" ? str(a[0]) : "project";
      const out: string[] = [];
      for (const row of costBy(records, by, num(a[1], 0))) {
        if (out.length >= LISTS_MAX) break;
        out.push(costText(row));
      }
      return answerText(listText(out));
    }
    case "records.outcomes": {
      const records = recordsOf(rt);
      if (records === null)
        return answerText(
          objectText(
            ["counts", "recent"],
            [
              listText(["ok", "error", "interrupted", "limit"].map((o: string) => objectText(["outcome", "turns"], [json(o), "0"]))),
              "[]",
            ],
          ),
        );
      const report = outcomes(records, num(a[0], 0), str(a[1]));
      const counts: string[] = [];
      for (const count of report.counts) counts.push(objectText(["outcome", "turns"], [json(count.outcome), String(count.turns)]));
      const recent: string[] = [];
      for (const turn of report.recent) recent.push(objectText(["session", "at", "outcome", "reason"], [json(turn.session), String(turn.at), json(turn.outcome), json(turn.reason)]));
      return answerText(objectText(["counts", "recent"], [listText(counts), listText(recent)]));
    }
    case "records.projects": {
      const records = recordsOf(rt);
      if (records === null) return answerText("[]");
      const out: string[] = [];
      for (const p of listProjects(records)) {
        if (out.length >= LISTS_MAX) break;
        out.push(projectText(p));
      }
      return answerText(listText(out));
    }
    case "records.tasks": {
      const records = recordsOf(rt);
      if (records === null) return answerText("[]");
      const r = filterOf(a[0]);
      const filter = new TaskFilter();
      if (r !== null) {
        filter.project = str(r["project"]);
        filter.state = str(r["state"]);
        filter.session = str(r["session"]);
        filter.kind = str(r["kind"]);
        filter.source = str(r["source"]);
        filter.sinceMs = num(r["since"], 0);
      }
      const out: string[] = [];
      for (const t of listTasks(records, filter)) {
        if (out.length >= LISTS_MAX) break;
        out.push(taskText(t));
      }
      return answerText(listText(out));
    }
    case "records.projectOf": {
      const records = recordsOf(rt);
      if (records === null) return answer(null);
      const p = records.project(str(a[0]));
      const info = new ProjectInfo();
      info.id = p.id;
      info.name = p.name;
      info.rootCommit = p.rootCommit;
      for (const f of p.folders) info.folders.push(f);
      info.createdMs = p.createdMs;
      const tasks = records.tasks(p.id);
      for (const state of TASK_STATES) {
        const count = new TaskCount();
        count.state = state;
        for (const t of tasks) if (t.state === state) count.tasks += 1;
        info.taskCounts.push(count);
      }
      return answerText(projectText(projectInfo(records, info)));
    }
    case "records.guide":
      return answer(rt.docs.recordsGuide);
    default:
      return null;
  }
};

/** The `records` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_RECORDS = new PreludePart("records", `        note: (tag, text, by) => call("records.note", String(tag), String(text), String(by ?? "agent")),
        subagentRun: (run) => call("records.subagentRun", run),
        sessions: (filter) => call("records.sessions", filter === undefined ? null : filter),
        session: (key, since, limit) => call("records.session", String(key), Number(since ?? 0), Number(limit ?? 100)),
        cost: (by, since) => call("records.cost", String(by), Number(since ?? 0)),
        outcomes: (since, project) => call("records.outcomes", Number(since ?? 0), String(project ?? "")),
        projects: () => call("records.projects"),
        tasks: (filter) => call("records.tasks", filter === undefined ? null : filter),
        projectOf: (folder) => call("records.projectOf", String(folder)),
        guide: () => call("records.guide"),
`);
