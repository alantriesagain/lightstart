// The shared task store's tools (ASSISTANT.md, Tasks): AddTask, UpdateTask and Tasks, offered by
// every harness. Tasks live in the records per project and are written by the hub.

const { str, num, list, strs } = harness.util;

const STATES = ["todo", "doing", "blocked", "review", "done", "dropped"];
const OPEN = ["todo", "doing", "blocked", "review"];

const pad2 = (n: number): string => (n < 10 ? "0" + String(n) : String(n));

const localTime = (at: number): string => {
  const d = new Date(at);
  return String(d.getFullYear()) + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
};

const localDate = (at: number, hasTime: boolean): string => {
  if (hasTime) return localTime(at);
  const d = new Date(at);
  return String(d.getFullYear()) + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
};

const cut = (text: string, max = 300): string => {
  const one = text.replace(/[ \t\r\n]+/g, " ").trim();
  return one.length > max ? one.slice(0, max) + "..." : one;
};

/** A due date as epoch ms from a number, a date, a local date-time or an ISO time; NaN when unreadable. */
const parseDue = (value: unknown): number => {
  if (typeof value === "number") return isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  const text = str(value).trim();
  if (text.length === 0) return 0;
  if (/^[0-9]+$/.test(text)) return Number(text);
  const date = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text);
  if (date !== null) return new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3])).getTime();
  const when = /^([0-9]{4})-([0-9]{2})-([0-9]{2})[ T]([0-9]{2}):([0-9]{2})$/.exec(text);
  if (when !== null) return new Date(Number(when[1]), Number(when[2]) - 1, Number(when[3]), Number(when[4]), Number(when[5])).getTime();
  const parsed = Date.parse(text);
  return isFinite(parsed) ? parsed : Number.NaN;
};

const taskAnswer = (task: harness.RecordTask): string => {
  const sessions = task.sessions.length > 0 ? " sessions=" + task.sessions.join(",") : "";
  const note = task.note.length > 0 ? " note=" + cut(task.note) : "";
  const due = task.due > 0 ? " due=" + localDate(task.due, task.hasTime) : "";
  const kind = task.kind.length > 0 ? " kind=" + task.kind : "";
  const link = task.link.length > 0 ? " link=" + task.link : "";
  const source = task.source.length > 0 ? " source=" + task.source : "";
  return "Task " + task.id + " (rev " + String(task.rev) + ") in " + task.project + ": " + task.state + " " + task.title + sessions + note + due + kind + link + source + ".";
};

const projectIdOf = (api: harness.Api, value: string): string => {
  for (const p of api.records.projects()) if (p.id === value) return p.id;
  return api.records.projectOf(value).id;
};

const sessionProject = (api: harness.Api): string => {
  const folders = api.folders.list();
  const folder = folders.length > 0 ? folders[0] : "";
  if (folder.length === 0) return "";
  return api.records.projectOf(folder).id;
};

const TASKS = {
  type: "object",
  properties: {
    project: { type: "string", description: "A project id, a folder it was seen at, or * for every project; left out, the session's own project." },
    state: { type: "string", enum: STATES, description: "todo, doing, blocked, review, done or dropped; left out, the open ones (todo, doing, blocked, review)." },
    kind: { type: "string", description: "Only tasks of this kind (deadline, question, form, login, ...)." },
    source: { type: "string", description: "Only tasks from this harness or plugin." },
    session: { type: "string", description: "A session key that works on the task." },
    since: { type: "number", description: "Only tasks updated at or after this time (epoch ms)." },
  },
};

const ADD_TASK = {
  type: "object",
  properties: {
    project: { type: "string", description: "A project id, or a folder it was seen at; left out, the session's own project." },
    title: { type: "string", description: "What the task is." },
    state: { type: "string", enum: STATES, description: "todo (the default), doing, blocked, review, done or dropped." },
    note: { type: "string", description: "A short note about it." },
    sessions: { type: "array", items: { type: "string" }, description: "Session keys that work on it." },
    due: { type: ["number", "string"], description: "When it is due: epoch ms, YYYY-MM-DD, YYYY-MM-DD HH:MM (local), or an ISO time; 0 or left out for none." },
    hasTime: { type: "boolean", description: "Whether the due date's time of day matters; false means due all that day." },
    kind: { type: "string", description: "What kind of thing it is: deadline, question, form, login, ..." },
    link: { type: "string", description: "A URL or a path in the project." },
    source: { type: "string", description: "The harness or plugin that made it." },
  },
  required: ["title"],
};

const UPDATE_TASK = {
  type: "object",
  properties: {
    project: { type: "string", description: "A project id, or a folder it was seen at; left out, the session's own project." },
    id: { type: "string", description: "The task id." },
    title: { type: "string", description: "A new title." },
    state: { type: "string", enum: STATES, description: "todo, doing, blocked, review, done or dropped." },
    note: { type: "string", description: "A new note." },
    sessions: { type: "array", items: { type: "string" }, description: "The session keys that work on it, replacing the list." },
    due: { type: ["number", "string"], description: "When it is due: epoch ms, YYYY-MM-DD, YYYY-MM-DD HH:MM (local), or an ISO time; 0 clears it." },
    hasTime: { type: "boolean", description: "Whether the due date's time of day matters; false means due all that day." },
    kind: { type: "string", description: "What kind of thing it is; empty clears it." },
    link: { type: "string", description: "A URL or a path in the project; empty clears it." },
    source: { type: "string", description: "The harness or plugin that made it; empty clears it." },
  },
  required: ["id"],
};

harness.plugin({
  id: "tasks",
  activate(api) {
    api.tools.add({
      name: "Tasks",
      category: "tasks",
      description:
        "List a project's tasks at their latest revision as plain lines with local dates. The project defaults to the session's own (`*` for every project); open tasks (todo, doing, blocked, review) are listed by default, and state filters one state. Use it to see work waiting on the user or under way.",
      input: TASKS,
      call: (args) => {
        const requested = str(args.project).trim();
        let project = "";
        if (requested === "*") project = "";
        else {
          const id = requested.length > 0 ? projectIdOf(api, requested) : sessionProject(api);
          if (id.length === 0) return "No tasks match.";
          project = id;
        }
        const state = str(args.state).trim();
        const rows = api.records.tasks({
          project,
          state,
          session: str(args.session),
          kind: str(args.kind).trim(),
          source: str(args.source).trim(),
          since: num(args.since, 0),
        });
        const kept: harness.RecordTask[] = [];
        for (const t of rows) {
          if (state.length === 0 && !OPEN.includes(t.state)) continue;
          kept.push(t);
        }
        if (kept.length === 0) return "No tasks match.";
        const lines: string[] = [];
        for (const t of kept) {
          const sessions = t.sessions.length > 0 ? " sessions=" + t.sessions.join(",") : "";
          const note = t.note.length > 0 ? " note=" + cut(t.note) : "";
          const due = t.due > 0 ? " due=" + localDate(t.due, t.hasTime) : "";
          const kind = t.kind.length > 0 ? " kind=" + t.kind : "";
          const link = t.link.length > 0 ? " link=" + t.link : "";
          const source = t.source.length > 0 ? " source=" + t.source : "";
          lines.push(t.id + " " + t.state + " " + t.project + " " + t.title + " rev=" + String(t.rev) + sessions + " updated=" + localTime(t.updatedMs) + note + due + kind + link + source);
        }
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "AddTask",
      category: "tasks",
      description:
        "Add a task to a project (an id or a folder; left out, the session's own project), with a title, optional state, note, session keys, due date, kind, link and source. Record actions waiting for the user as tasks, with a kind (deadline, question, form, login, ...) and a due date when there is one. It answers the task (its id included) as it is now, or why not.",
      input: ADD_TASK,
      call: async (args) => {
        const requested = str(args.project).trim();
        const title = str(args.title).trim();
        const state = str(args.state).trim();
        const project = requested.length > 0 ? projectIdOf(api, requested) : sessionProject(api);
        if (project.length === 0) return "The task was not added: it needs a project, an id or a folder.";
        if (title.length === 0) return "The task was not added: it needs a title.";
        if (state.length > 0 && !STATES.includes(state)) return "The task was not added: state must be one of " + STATES.join(", ") + ".";
        const change: { project: string; title: string; state?: string; note?: string; sessions?: string[]; due?: number; hasTime?: boolean; kind?: string; link?: string; source?: string } = { project, title };
        if (state.length > 0) change.state = state;
        const note = str(args.note);
        if (note.length > 0) change.note = note;
        const sessions = strs(args.sessions);
        if (sessions.length > 0) change.sessions = sessions;
        if (args.due !== undefined) {
          const due = parseDue(args.due);
          if (!isFinite(due) || due < 0) return "The task was not added: due is not a date (use epoch ms, YYYY-MM-DD, YYYY-MM-DD HH:MM or an ISO time).";
          change.due = due;
        }
        if (args.hasTime !== undefined) change.hasTime = args.hasTime === true;
        if (args.kind !== undefined) change.kind = str(args.kind).trim();
        if (args.link !== undefined) change.link = str(args.link).trim();
        if (args.source !== undefined) change.source = str(args.source).trim();
        const task = await api.hub.addTask(change);
        if (task === null) return "The task was not added: no hub answers (start one with lightcode --hub), or the change was refused.";
        return taskAnswer(task);
      },
    });

    api.tools.add({
      name: "UpdateTask",
      category: "tasks",
      description:
        "Change a task's title, state, note, session keys, due date, kind, link or source. Record actions waiting for the user as tasks, with a kind and a due date when there is one, and update them as things change; due 0 clears the due date and fields left out keep their value. It answers the task as it is now, or why not.",
      input: UPDATE_TASK,
      call: async (args) => {
        const requested = str(args.project).trim();
        const id = str(args.id).trim();
        const requestedState = str(args.state).trim();
        const project = requested.length > 0 ? projectIdOf(api, requested) : sessionProject(api);
        if (project.length === 0) return "The task was not updated: it needs a project, an id or a folder.";
        if (id.length === 0) return "The task was not updated: it needs a task id.";
        if (requestedState.length > 0 && !STATES.includes(requestedState)) return "The task was not updated: state must be one of " + STATES.join(", ") + ".";
        const change: { project: string; id: string; title?: string; state?: string; note?: string; sessions?: string[]; due?: number; hasTime?: boolean; kind?: string; link?: string; source?: string } = { project, id };
        let changed = false;
        const title = str(args.title).trim();
        if (title.length > 0) {
          change.title = title;
          changed = true;
        }
        if (requestedState.length > 0) {
          change.state = requestedState;
          changed = true;
        }
        if (args.note !== undefined) {
          change.note = str(args.note);
          changed = true;
        }
        if (args.sessions !== undefined) {
          change.sessions = list(args.sessions).map((v) => String(v));
          changed = true;
        }
        if (args.due !== undefined) {
          const due = parseDue(args.due);
          if (!isFinite(due) || due < 0) return "The task was not updated: due is not a date (use epoch ms, YYYY-MM-DD, YYYY-MM-DD HH:MM or an ISO time).";
          change.due = due;
          changed = true;
        }
        if (args.hasTime !== undefined) {
          change.hasTime = args.hasTime === true;
          changed = true;
        }
        if (args.kind !== undefined) {
          change.kind = str(args.kind).trim();
          changed = true;
        }
        if (args.link !== undefined) {
          change.link = str(args.link).trim();
          changed = true;
        }
        if (args.source !== undefined) {
          change.source = str(args.source).trim();
          changed = true;
        }
        if (!changed) return "The task was not updated: give a title, state, note, sessions, due, hasTime, kind, link or source.";
        const task = await api.hub.updateTask(change);
        if (task === null) return "The task was not updated: no hub answers (start one with lightcode --hub), or the change was refused.";
        return taskAnswer(task);
      },
    });
  },
});

export {};
