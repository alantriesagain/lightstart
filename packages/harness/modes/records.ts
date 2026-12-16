// --records: queries over the records store, printed and exited, like --version. It starts no
// interface: the assistant's plugin and this CLI share the services' records-query.
import {
  CostRow,
  OutcomeCount,
  OutcomeTurn,
  ProjectInfo,
  SessionFilter,
  TaskCount,
  TaskFilter,
  TimelineEvent,
  costBy,
  listProjects,
  listSessions,
  listTasks,
  outcomes,
  sessionTimeline,
} from "../services/records-query.ts";
import { Records } from "../services/records.ts";
import { identity } from "../identity.ts";
import type { SessionRecordMeta, TaskRecord } from "../conversation/journal-types.ts";

const USAGE = [
  "usage: " + identity.name + " --records <command> [options]",
  "",
  "commands:",
  "  list      [--project <id>] [--folder <path>] [--state <s>] [--since <24h|7d|ms>]",
  "  show <agent>-<id>",
  "  cost      [--by project|day|session] [--since <24h|7d|ms>]",
  "  outcomes  [--since <24h|7d|ms>] [--project <id>]",
  "  tasks     [--project <id>] [--state <s>] [--session <agent>-<id>] [--since <24h|7d|ms>]",
  "  projects",
  "",
  "options:",
  "  --root <dir>  the records store (default: ~/" + identity.storeFolder + "/records)",
  "  --json        one JSON object per line",
].join("\n");

const pad2 = (n: number): string => (n < 10 ? "0" + String(n) : String(n));

const formatTime = (at: number): string => {
  const d = new Date(at);
  return (
    String(d.getFullYear()) +
    "-" +
    pad2(d.getMonth() + 1) +
    "-" +
    pad2(d.getDate()) +
    " " +
    pad2(d.getHours()) +
    ":" +
    pad2(d.getMinutes())
  );
};

const costText = (n: number): string => {
  const scaled = Math.round(n * 10000);
  const whole = Math.floor(scaled / 10000);
  let frac = String(scaled - whole * 10000);
  while (frac.length < 4) frac = "0" + frac;
  return String(whole) + "." + frac;
};

const trimRight = (text: string): string => {
  let end = text.length;
  while (end > 0 && text.charAt(end - 1) === " ") end--;
  return text.slice(0, end);
};

const printTable = (out: (line: string) => void, headers: string[], rows: string[][]): void => {
  const widths: number[] = [];
  for (let i = 0; i < headers.length; i++) widths.push(headers[i].length);
  for (const row of rows)
    for (let i = 0; i < row.length; i++) if (row[i].length > widths[i]) widths[i] = row[i].length;
  const lineOf = (cells: string[]): string => {
    const parts: string[] = [];
    for (let i = 0; i < cells.length; i++) {
      let cell = cells[i];
      while (cell.length < widths[i]) cell = cell + " ";
      parts.push(cell);
    }
    return trimRight(parts.join(" "));
  };
  out(lineOf(headers));
  for (const row of rows) out(lineOf(row));
};

const parseSince = (value: string, now: number): number => {
  const text = value.trim();
  if (text.length === 0) return -1;
  const unit = text.charAt(text.length - 1);
  if (unit === "h" || unit === "d" || unit === "m" || unit === "s" || unit === "w") {
    const n = Number(text.slice(0, text.length - 1));
    if (!isFinite(n) || n < 0) return -1;
    const mult = unit === "h" ? 3600000 : unit === "d" ? 86400000 : unit === "m" ? 60000 : unit === "s" ? 1000 : 604800000;
    return now - n * mult;
  }
  const n = Number(text);
  if (!isFinite(n)) return -1;
  return n;
};

const metaJson = (m: SessionRecordMeta): unknown => m.toJson();

const eventJson = (e: TimelineEvent): unknown => ({ at: e.at, kind: e.kind, line: e.line });

const costJson = (row: CostRow): unknown => ({
  key: row.key,
  sessions: row.sessions,
  turns: row.turns,
  costUsd: row.costUsd,
  tokensIn: row.tokensIn,
  tokensOut: row.tokensOut,
  cacheRead: row.cacheRead,
  cacheWrite: row.cacheWrite,
  thinking: row.thinking,
});

const countJson = (count: OutcomeCount): unknown => ({ outcome: count.outcome, turns: count.turns });

const outcomeJson = (turn: OutcomeTurn): unknown => ({
  session: turn.session,
  at: turn.at,
  outcome: turn.outcome,
  reason: turn.reason,
});

const taskJson = (t: TaskRecord): unknown => t.toJson();

const projectJson = (p: ProjectInfo): unknown => {
  const folders: unknown[] = [];
  for (const f of p.folders) folders.push(f);
  const taskCounts: unknown[] = [];
  for (const count of p.taskCounts) taskCounts.push({ state: count.state, tasks: count.tasks });
  return { id: p.id, name: p.name, rootCommit: p.rootCommit, folders, createdMs: p.createdMs, taskCounts };
};

const metaLines = (out: (line: string) => void, m: SessionRecordMeta): void => {
  out("id: " + m.id);
  out("agent: " + m.agent);
  out("project: " + m.project);
  out("folder: " + m.folder);
  out("folders: " + m.folders.join(", "));
  out("title: " + m.title);
  out("state: " + m.state);
  out("task: " + m.task);
  out("startedMs: " + String(m.startedMs));
  out("updatedMs: " + String(m.updatedMs));
  out("turns: " + String(m.turns));
  out("costUsd: " + costText(m.costUsd));
  out("tokensIn: " + String(m.tokensIn));
  out("tokensOut: " + String(m.tokensOut));
  out("cacheRead: " + String(m.cacheRead));
  out("cacheWrite: " + String(m.cacheWrite));
  out("thinking: " + String(m.thinking));
  out("outcome: " + m.outcome);
  out("reason: " + m.reason);
  out("model: " + m.model);
  out("pid: " + String(m.pid));
  out("transcript: " + m.transcript);
};

/** Run one --records command, writing its lines through `out`; the answer is the exit code. */
export const runRecords = (argv: readonly string[], out: (line: string) => void, now: number): number => {
  let root = Records.defaultRoot();
  let json = false;
  let project = "";
  let folder = "";
  let state = "";
  let session = "";
  let by = "project";
  let since = 0;
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--records") continue;
    if (a === "--json") {
      json = true;
      continue;
    }
    if (a === "--root") {
      root = argv[i + 1] ?? "";
      i++;
      continue;
    }
    if (a === "--project") {
      project = argv[i + 1] ?? "";
      i++;
      continue;
    }
    if (a === "--folder") {
      folder = argv[i + 1] ?? "";
      i++;
      continue;
    }
    if (a === "--state") {
      state = argv[i + 1] ?? "";
      i++;
      continue;
    }
    if (a === "--since") {
      const value = argv[i + 1] ?? "";
      since = parseSince(value, now);
      if (since < 0) {
        out("unknown --since value: " + value);
        out(USAGE);
        return 2;
      }
      i++;
      continue;
    }
    if (a === "--session") {
      session = argv[i + 1] ?? "";
      i++;
      continue;
    }
    if (a === "--by") {
      by = argv[i + 1] ?? "";
      if (by !== "project" && by !== "day" && by !== "session") {
        out("unknown --by value: " + by);
        out(USAGE);
        return 2;
      }
      i++;
      continue;
    }
    if (a.startsWith("--")) {
      out("unknown option: " + a);
      out(USAGE);
      return 2;
    }
    positional.push(a);
  }

  const command = positional.length > 0 ? positional[0] : "";
  const records = new Records(root);

  if (command === "list") {
    const filter = new SessionFilter();
    filter.project = project;
    filter.folder = folder;
    filter.state = state;
    filter.sinceMs = since;
    const sessions = listSessions(records, filter);
    if (json) {
      for (const m of sessions) out(JSON.stringify(metaJson(m)));
      return 0;
    }
    const rows: string[][] = [];
    for (const m of sessions)
      rows.push([m.agent, m.id, m.state, formatTime(m.updatedMs), m.project, m.title]);
    printTable(out, ["AGENT", "ID", "STATE", "UPDATED", "PROJECT", "TITLE"], rows);
    return 0;
  }

  if (command === "show") {
    const spec = positional.length > 1 ? positional[1] : "";
    // An app id names its folder; an older `<agent>-<agent session id>` key is looked up by the agent's id.
    let m = records.readMeta("", spec);
    const dash = spec.indexOf("-");
    if (m === null && dash > 0 && dash !== spec.length - 1) m = records.findByAgentSession(spec.slice(0, dash), spec.slice(dash + 1));
    if (m === null) {
      out("no session " + spec);
      return 1;
    }
    const timeline = sessionTimeline(records, m.agent, m.id);
    if (json) {
      out(JSON.stringify(metaJson(m)));
      for (const e of timeline) out(JSON.stringify(eventJson(e)));
      return 0;
    }
    metaLines(out, m);
    out("events: " + String(timeline.length));
    for (const e of timeline) out(String(e.at) + " " + e.kind + " " + e.line);
    return 0;
  }

  if (command === "cost") {
    const rows = costBy(records, by, since);
    if (json) {
      for (const row of rows) out(JSON.stringify(costJson(row)));
      return 0;
    }
    const cells: string[][] = [];
    for (const row of rows)
      cells.push([
        row.key,
        String(row.sessions),
        String(row.turns),
        costText(row.costUsd),
        String(row.tokensIn),
        String(row.tokensOut),
        String(row.cacheRead),
        String(row.cacheWrite),
        String(row.thinking),
      ]);
    printTable(out, ["KEY", "SESSIONS", "TURNS", "COST", "IN", "OUT", "CACHE_R", "CACHE_W", "THINK"], cells);
    return 0;
  }

  if (command === "outcomes") {
    const report = outcomes(records, since, project);
    if (json) {
      for (const count of report.counts) out(JSON.stringify(countJson(count)));
      for (const turn of report.recent) out(JSON.stringify(outcomeJson(turn)));
      return 0;
    }
    const counts: string[][] = [];
    for (const count of report.counts) counts.push([count.outcome, String(count.turns)]);
    printTable(out, ["OUTCOME", "TURNS"], counts);
    out("");
    const recent: string[][] = [];
    for (const turn of report.recent) recent.push([turn.session, formatTime(turn.at), turn.outcome, turn.reason]);
    printTable(out, ["SESSION", "AT", "OUTCOME", "REASON"], recent);
    return 0;
  }

  if (command === "tasks") {
    const filter = new TaskFilter();
    filter.project = project;
    filter.state = state;
    filter.session = session;
    filter.sinceMs = since;
    const tasks = listTasks(records, filter);
    if (json) {
      for (const t of tasks) out(JSON.stringify(taskJson(t)));
      return 0;
    }
    const rows: string[][] = [];
    for (const t of tasks) rows.push([t.id, t.state, t.project, t.title, t.sessions.join(", "), formatTime(t.updatedMs)]);
    printTable(out, ["ID", "STATE", "PROJECT", "TITLE", "SESSIONS", "UPDATED"], rows);
    return 0;
  }

  if (command === "projects") {
    const projects = listProjects(records);
    if (json) {
      for (const p of projects) out(JSON.stringify(projectJson(p)));
      return 0;
    }
    const headers: string[] = ["ID", "NAME", "ROOT", "FOLDERS", "CREATED"];
    const counts: TaskCount[] = projects.length > 0 ? projects[0].taskCounts : [];
    for (const count of counts) headers.push(count.state.toUpperCase());
    const rows: string[][] = [];
    for (const p of projects) {
      const cells: string[] = [p.id, p.name, p.rootCommit, p.folders.join(", "), formatTime(p.createdMs)];
      for (const count of p.taskCounts) cells.push(String(count.tasks));
      rows.push(cells);
    }
    printTable(out, headers, rows);
    return 0;
  }

  out(USAGE);
  return 2;
};

export const main = async (argv: readonly string[]): Promise<number> =>
  runRecords(argv, (line: string): void => console.log(line), Date.now());
