// The hub's task file (ASSISTANT.md, Tasks): <records root>/projects/<project>/tasks.jsonl, one
// TaskRecord line per revision, the last line of an id its current state. The hub is the file's one
// writer; it reads each project's file once, keeps the latest revision of each task in memory, and
// appends every add and update.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { num, parseJson, recordOf, str, strs } from "@lightstart/lib/json.ts";
import { JOURNAL_VERSION, TaskRecord, TASK_STATES, TASK_TODO } from "../conversation/journal-types.ts";
import type { TaskChange } from "./protocol.ts";

/** A part of a folder name: every character outside [A-Za-z0-9._-] becomes "_" (as records.ts names one). */
const projectPart = (text: string): string => text.replace(/[^A-Za-z0-9._-]/g, "_");

/** A task read from one line of its file, or null when the line is not one. */
export const taskOf = (value: unknown): TaskRecord | null => {
  const r = recordOf(value);
  if (r === null) return null;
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
  if (t.id.length === 0) return null;
  return t;
};

/** The line a task is appended as. */
const lineOf = (t: TaskRecord): string => {
  const v: unknown = {
    v: JOURNAL_VERSION,
    id: t.id,
    rev: t.rev,
    project: t.project,
    title: t.title,
    state: t.state,
    sessions: t.sessions,
    by: t.by,
    note: t.note,
    due: t.due,
    hasTime: t.hasTime,
    kind: t.kind,
    link: t.link,
    source: t.source,
    createdMs: t.createdMs,
    updatedMs: t.updatedMs,
  };
  return JSON.stringify(v) + "\n";
};

/** One project's tasks in memory: the latest revision of each, loaded from the file on first use. */
export class TaskBook {
  readonly recordsRoot: string;
  private readonly known = new Map<string, Map<string, TaskRecord>>();
  private counter = 0;

  constructor(recordsRoot: string) {
    this.recordsRoot = recordsRoot;
  }

  private tasksPath(project: string): string {
    return join(this.recordsRoot, "projects", projectPart(project), "tasks.jsonl");
  }

  private load(project: string): Map<string, TaskRecord> {
    const had = this.known.get(project);
    if (had !== undefined) return had;
    const tasks = new Map<string, TaskRecord>();
    const path = this.tasksPath(project);
    if (existsSync(path)) {
      const text = readFileSync(path, "utf8");
      for (const line of text.split("\n")) {
        if (line.trim().length === 0) continue;
        const t = taskOf(parseJson(line));
        if (t !== null) tasks.set(t.id, t);
      }
    }
    this.known.set(project, tasks);
    return tasks;
  }

  private append(project: string, t: TaskRecord): void {
    const path = this.tasksPath(project);
    mkdirSync(join(this.recordsRoot, "projects", projectPart(project)), { recursive: true, mode: 0o700 });
    appendFileSync(path, lineOf(t));
  }

  /** The latest revision of task `id` in `project`, or null when there is none. */
  get(project: string, id: string): TaskRecord | null {
    const t = this.load(project).get(id);
    return t === undefined ? null : t;
  }

  /** A new task (rev 1, todo unless `change.state` names another). Its record, or why not. */
  add(change: TaskChange, nowMs: number): TaskRecord | string {
    if (change.project.length === 0) return "a project is needed";
    const state = change.state.length > 0 ? change.state : TASK_TODO;
    if (!TASK_STATES.includes(state)) return "unknown state: " + state;
    const tasks = this.load(change.project);
    this.counter++;
    let id = "t-" + String(nowMs) + "-" + String(this.counter);
    while (tasks.has(id)) {
      this.counter++;
      id = "t-" + String(nowMs) + "-" + String(this.counter);
    }
    const t = new TaskRecord();
    t.id = id;
    t.rev = 1;
    t.project = change.project;
    t.title = change.title;
    t.state = state;
    t.sessions = change.hasSessions ? change.sessions : [];
    t.by = change.by;
    t.note = change.note;
    t.due = change.hasDue ? change.due : 0;
    t.hasTime = change.hasHasTime ? change.hasTime : false;
    t.kind = change.hasKind ? change.kind : "";
    t.link = change.hasLink ? change.link : "";
    t.source = change.hasSource ? change.source : "";
    t.createdMs = nowMs;
    t.updatedMs = nowMs;
    this.append(change.project, t);
    tasks.set(t.id, t);
    return t;
  }

  /** The task's next revision, the fields `change` gives replacing its own. Its record, or why not. */
  update(change: TaskChange, nowMs: number): TaskRecord | string {
    if (change.project.length === 0) return "a project is needed";
    if (change.id.length === 0) return "a task id is needed";
    const tasks = this.load(change.project);
    const current = tasks.get(change.id);
    if (current === undefined) return "no task " + change.id;
    if (change.state.length > 0 && !TASK_STATES.includes(change.state)) return "unknown state: " + change.state;
    const t = new TaskRecord();
    t.id = current.id;
    t.rev = current.rev + 1;
    t.project = current.project;
    t.title = change.title.length > 0 ? change.title : current.title;
    t.state = change.state.length > 0 ? change.state : current.state;
    t.sessions = change.hasSessions ? change.sessions : current.sessions;
    t.by = change.by;
    t.note = change.note.length > 0 ? change.note : current.note;
    t.due = change.hasDue ? change.due : current.due;
    t.hasTime = change.hasHasTime ? change.hasTime : current.hasTime;
    t.kind = change.hasKind ? change.kind : current.kind;
    t.link = change.hasLink ? change.link : current.link;
    t.source = change.hasSource ? change.source : current.source;
    t.createdMs = current.createdMs;
    t.updatedMs = nowMs;
    this.append(change.project, t);
    tasks.set(t.id, t);
    return t;
  }

  /** The latest revision of each task, oldest first. */
  list(project: string): TaskRecord[] {
    const out: TaskRecord[] = [];
    this.load(project).forEach((t: TaskRecord) => out.push(t));
    out.sort((a: TaskRecord, b: TaskRecord) => (a.createdMs !== b.createdMs ? a.createdMs - b.createdMs : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return out;
  }
}
