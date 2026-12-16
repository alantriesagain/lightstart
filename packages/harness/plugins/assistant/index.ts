// The assistant's tools (ASSISTANT.md, The assistant): the records queries it needs to answer
// questions over every project, the live lightcodes and messages into them, and tasks. The plugin is
// on only where config.json's assistant section says { "enabled": true }, which lightcode --assistant
// writes into its own folder, so no other lightcode offers these tools.

const { str, num, obj, strs } = harness.util;

const COST_TAGS = ["project", "day", "session"];

const pad2 = (n: number): string => (n < 10 ? "0" + String(n) : String(n));

/** An epoch time as the local `YYYY-MM-DD HH:MM`. */
const localTime = (at: number): string => {
  const d = new Date(at);
  return String(d.getFullYear()) + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
};

/** A cost with 4 decimals, built from integers so the text does not drift. */
const costText = (n: number): string => {
  const scaled = Math.round(n * 10000);
  const whole = Math.floor(scaled / 10000);
  let frac = String(scaled - whole * 10000);
  while (frac.length < 4) frac = "0" + frac;
  return String(whole) + "." + frac;
};

/** A long text cut to `max` characters with a mark at the end. */
const cut = (text: string, max = 300): string => {
  const one = text.replace(/[ \t\r\n]+/g, " ").trim();
  return one.length > max ? one.slice(0, max) + "..." : one;
};

/** `24h`, `7d`, `30m`, a local date `YYYY-MM-DD`, or epoch milliseconds; 0 for everything. */
const parseSince = (value: unknown): number => {
  if (typeof value === "number") return isFinite(value) ? value : 0;
  const text = str(value).trim();
  if (text.length === 0) return 0;
  if (/^[0-9]+$/.test(text)) return Number(text);
  const rel = /^([0-9]+)(m|h|d)$/.exec(text);
  if (rel !== null) {
    const n = Number(rel[1]);
    const unit = rel[2];
    const mult = unit === "m" ? 60000 : unit === "h" ? 3600000 : 86400000;
    return Date.now() - n * mult;
  }
  const date = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text);
  if (date !== null) return new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3])).getTime();
  return 0;
};

/** The project names by id, for the rows that name only an id. */
const projectNames = (api: harness.Api): Map<string, string> => {
  const names = new Map<string, string>();
  for (const p of api.records.projects()) names.set(p.id, p.name);
  return names;
};

const nameOf = (names: Map<string, string>, id: string): string => {
  const name = names.get(id);
  return name !== undefined && name.length > 0 ? name : id;
};

const eventLine = (event: harness.RecordEvent): string => {
  const f = event.fields;
  const parts: string[] = [localTime(event.at), event.kind];
  if (event.kind === "turn.end") {
    parts.push("outcome=" + str(f["outcome"]), "ms=" + String(num(f["ms"])), "cost=" + costText(num(f["costUsd"])));
  } else if (event.kind === "turn.start") {
    parts.push("from=" + str(f["from"]), cut(str(f["text"])));
  } else if (event.kind === "note") {
    parts.push("[" + str(f["tag"]) + "]", cut(str(f["text"])));
  } else if (event.kind === "request.open") {
    parts.push("kind=" + str(f["kind"]), "name=" + str(f["name"]));
  } else if (event.kind === "request.answer") {
    parts.push("kind=" + str(f["kind"]), "waited=" + String(num(f["waitedMs"])) + "ms", "by=" + str(f["by"]), "outcome=" + str(f["outcome"]));
  } else if (event.kind === "commit") {
    parts.push(str(f["sha"]).slice(0, 12), cut(str(f["subject"]), 120));
  } else if (event.kind === "files") {
    parts.push("files=" + strs(f["paths"]).join(", "));
  } else if (event.kind === "summary" || event.kind === "message.in") {
    parts.push("scope=" + str(f["scope"]), "from=" + str(f["from"]), cut(str(f["text"])));
  } else {
    const raw = JSON.stringify(f);
    parts.push(cut(raw === undefined ? "" : raw, 200));
  }
  return parts.join(" ");
};

const SESSIONS = {
  type: "object",
  properties: {
    project: { type: "string", description: "A project id; left out, every project." },
    folder: { type: "string", description: "A folder the session may write in." },
    state: { type: "string", description: "working, waiting, idle, failed, limited or stopped." },
    agent: { type: "string", description: "The agent, such as claude, opencode or light-agent." },
    since: { type: "string", description: "24h, 7d, 30m, a date YYYY-MM-DD, or epoch ms." },
    limit: { type: "integer", description: "How many sessions, 30 by default and 200 at most." },
  },
};

const SESSION = {
  type: "object",
  properties: {
    key: { type: "string", description: "The session key, <agent>-<id>." },
    since: { type: "string", description: "Only events at or after this time: 24h, 7d, 30m, a date YYYY-MM-DD, or epoch ms." },
    limit: { type: "integer", description: "How many events, 30 by default and 200 at most." },
  },
  required: ["key"],
};

const COST = {
  type: "object",
  properties: {
    by: { type: "string", enum: COST_TAGS, description: "project (the default), day or session." },
    since: { type: "string", description: "24h, 7d, 30m, a date YYYY-MM-DD, or epoch ms." },
  },
};

const OUTCOMES = {
  type: "object",
  properties: {
    since: { type: "string", description: "24h, 7d, 30m, a date YYYY-MM-DD, or epoch ms." },
    project: { type: "string", description: "A project id; left out, every project." },
  },
};

const PROJECTS = { type: "object", properties: {} };

const RECORDS_GUIDE = { type: "object", properties: {} };

const LIVE = { type: "object", properties: {} };

const SEND = {
  type: "object",
  properties: {
    target: { type: "string", description: "A session key from Live or Sessions." },
    text: { type: "string", description: "The message, whole." },
  },
  required: ["target", "text"],
};

const ANSWER_ACCESS = {
  type: "object",
  properties: {
    target: { type: "string", description: "A session key from Live or Sessions." },
    path: { type: "string", description: "The folder the request is for." },
    grant: { type: "boolean", description: "Whether the folder is granted." },
    reason: { type: "string", description: "Why, in one sentence, for the user." },
  },
  required: ["target", "path", "grant", "reason"],
};

const DISPATCH = {
  type: "object",
  properties: {
    folder: { type: "string", description: "The folder the new session works in." },
    prompt: { type: "string", description: "Its first message, sent once the app is up." },
    agent: { type: "string", description: "The agent to use; left out, the folder's default." },
    resume: { type: "string", description: "A session to resume; left out, a new one." },
    task: { type: "string", description: "The task it works on, a task id in the folder's project; left out, none." },
    worker: { type: "string", description: "A worker's name, or any to let lightcode pick the least loaded one that runs the agent." },
  },
  required: ["folder", "prompt"],
};

harness.plugin({
  id: "assistant",
  defaults: () => ({ enabled: false }),
  activate(api) {
    const section = obj(api.settings.section());
    if (section === null || section["enabled"] !== true) return;

    api.tools.add({
      name: "Sessions",
      category: "assistant",
      description:
        "List sessions across projects, newest first, filtered by project, folder, state, agent or time, with each one's turns, cost and latest summary. Use it to find a session's key or see what ran recently.",
      input: SESSIONS,
      call: (args) => {
        const filter = {
          project: str(args.project),
          folder: str(args.folder),
          state: str(args.state),
          agent: str(args.agent),
          since: parseSince(args.since),
        };
        let limit = num(args.limit, 30);
        if (limit < 1) limit = 30;
        if (limit > 200) limit = 200;
        const names = projectNames(api);
        const rows = api.records.sessions(filter).slice(0, limit);
        if (rows.length === 0) return "No sessions match.";
        const lines: string[] = [];
        for (const m of rows) {
          const title = m.title.length > 0 ? m.title : "(untitled)";
          let line = m.key + " " + m.state + " " + nameOf(names, m.project) + " " + title + " turns=" + String(m.turns) + " cost=" + costText(m.costUsd) + " updated=" + localTime(m.updatedMs);
          if (m.summary.length > 0) line += "\n  summary: " + cut(m.summary);
          lines.push(line);
        }
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "Session",
      category: "assistant",
      description:
        "Read one session by key: its meta and its latest events (turns, notes, requests, commits, files). Use it after Sessions to see what a session did and how it ended.",
      input: SESSION,
      call: (args) => {
        const key = str(args.key).trim();
        if (key.length === 0) return "No session key was given.";
        let limit = num(args.limit, 30);
        if (limit < 1) limit = 30;
        if (limit > 200) limit = 200;
        const found = api.records.session(key, parseSince(args.since), limit);
        if (found === null) return "No session with key " + key + ".";
        const m = found.meta;
        const lines: string[] = [
          "key: " + m.key,
          "id: " + m.id,
          "agent: " + m.agent,
          "project: " + m.project,
          "folder: " + m.folder,
          "folders: " + m.folders.join(", "),
          "title: " + (m.title.length > 0 ? m.title : "(untitled)"),
          "state: " + m.state,
          "task: " + (m.task.length > 0 ? m.task : "none"),
          "started: " + localTime(m.startedMs),
          "updated: " + localTime(m.updatedMs),
          "turns: " + String(m.turns),
          "cost: " + costText(m.costUsd),
          "tokens: in=" + String(Math.round(m.tokensIn)) + " out=" + String(Math.round(m.tokensOut)),
          "outcome: " + m.outcome + (m.reason.length > 0 ? " (" + cut(m.reason) + ")" : ""),
          "model: " + m.model,
          "transcript: " + m.transcript,
        ];
        if (m.summary.length > 0) lines.push("summary: " + cut(m.summary));
        lines.push("");
        lines.push(found.events.length > 0 ? "events:" : "No events at or after that time.");
        for (const event of found.events) lines.push(eventLine(event));
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "Cost",
      category: "assistant",
      description:
        "Cost and tokens by project, day or session since a time. Use it to answer what work cost or how many tokens it used.",
      input: COST,
      call: (args) => {
        const asked = str(args.by);
        const by = COST_TAGS.includes(asked) ? asked : "project";
        const rows = api.records.cost(by as "project" | "day" | "session", parseSince(args.since));
        if (rows.length === 0) return "No turns ended since that time.";
        const names = projectNames(api);
        const lines: string[] = [];
        for (const row of rows) {
          let line = row.key;
          if (by === "project") line += " " + nameOf(names, row.key);
          line +=
            " sessions=" + String(row.sessions) +
            " turns=" + String(row.turns) +
            " cost=" + costText(row.costUsd) +
            " in=" + String(Math.round(row.tokensIn)) +
            " out=" + String(Math.round(row.tokensOut)) +
            " cacheRead=" + String(Math.round(row.cacheRead)) +
            " cacheWrite=" + String(Math.round(row.cacheWrite)) +
            " thinking=" + String(Math.round(row.thinking));
          lines.push(line);
        }
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "Outcomes",
      category: "assistant",
      description:
        "How turns ended since a time, with counts and the recent turns that did not end ok. Use it to find failures, interruptions and rate limits.",
      input: OUTCOMES,
      call: (args) => {
        const report = api.records.outcomes(parseSince(args.since), str(args.project));
        const counts: string[] = [];
        for (const count of report.counts) counts.push(count.outcome + "=" + String(count.turns));
        const lines: string[] = [counts.length > 0 ? counts.join(" ") : "No turns ended since that time."];
        if (report.recent.length > 0) {
          lines.push("Not ok:");
          for (const turn of report.recent) lines.push(localTime(turn.at) + " " + turn.session + " " + turn.outcome + (turn.reason.length > 0 ? " " + cut(turn.reason) : ""));
        } else {
          lines.push("Every turn ended ok.");
        }
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "Projects",
      category: "assistant",
      description: "Every project with its folders and task counts by state. Use it to see what lightcode knows and which tasks are open.",
      input: PROJECTS,
      call: () => {
        const projects = api.records.projects();
        if (projects.length === 0) return "No projects are recorded.";
        const lines: string[] = [];
        for (const p of projects) {
          const counts: string[] = [];
          for (const count of p.tasks) counts.push(count.state + "=" + String(count.tasks));
          lines.push(p.id + " " + p.name + " folders=" + p.folders.join(", ") + " tasks=" + counts.join(","));
        }
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "RecordsGuide",
      category: "assistant",
      description:
        "The records guide: where lightcode keeps sessions, events and tasks and what each field means. Read it when a records question needs the file layout or event fields.",
      input: RECORDS_GUIDE,
      call: () => api.records.guide(),
    });

    api.tools.add({
      name: "Live",
      category: "assistant",
      description:
        "The lightcodes running now with their state, folder and title. Use it to find a session to message; when no hub answers, start one with lightcode --hub.",
      input: LIVE,
      call: async () => {
        const up = await api.hub.ensure(false);
        if (!up) return "No hub answers. Start one with lightcode --hub.";
        const rows = await api.hub.live();
        if (rows.length === 0) return "A hub runs, but no lightcodes are registered with it.";
        const lines: string[] = [];
        for (const l of rows) lines.push(l.key + " " + l.state + " " + l.folder + " " + (l.title.length > 0 ? l.title : "(untitled)"));
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "Send",
      category: "assistant",
      description:
        "Send a message into a running session, by a key from Live or Sessions. It reaches that session as the assistant's message, never the user's, and cannot approve or answer a request for the user. Send only when the user asked for it or agreed.",
      input: SEND,
      call: async (args) => {
        const target = str(args.target).trim();
        const text = str(args.text).trim();
        if (target.length === 0) return "Not sent: it needs a target, a key from Live or Sessions.";
        if (text.length === 0) return "Not sent: it needs text.";
        const answer = await api.hub.send(target, text);
        if (answer.delivered) return "Delivered to " + target + ".";
        if (answer.queued) return "Queued for " + target + ": it is busy, and the message runs when its turn ends.";
        const why = answer.why === "no hub" ? "no hub answers; start one with lightcode --hub" : answer.why.length > 0 ? answer.why : "the hub refused it";
        return "Not sent to " + target + ": " + why + ".";
      },
    });

    api.tools.add({
      name: "AnswerAccess",
      category: "assistant",
      description:
        "A session locked to its folders asked to write in another folder. Answer only when the user set that session to have the assistant answer its access requests and only within the rules the request carries, saying why in the reason; when the rules do not settle it, do not answer and leave the request to the user. The answer says whether the session took it.",
      input: ANSWER_ACCESS,
      call: async (args) => {
        const target = str(args.target).trim();
        const path = str(args.path).trim();
        const reason = str(args.reason);
        if (target.length === 0) return "Not answered: it needs a target, a key from Live or Sessions.";
        if (path.length === 0) return "Not answered: it needs the folder the request is for.";
        const answer = await api.hub.answerAccess(target, path, args.grant === true, reason);
        if (answer.ok) return "The session took the answer for " + path + ".";
        const why = answer.why === "no hub" ? "no hub answers; start one with lightcode --hub" : answer.why.length > 0 ? answer.why : "the session did not take it";
        return "Not answered for " + target + ": " + why + ".";
      },
    });

    api.tools.add({
      name: "Dispatch",
      category: "assistant",
      description:
        "Start a new session in a folder, run by the hub, with the prompt as its first message and, when given, the task it works on; the user watches or takes it over with lightcode --attach <key or pid>. Dispatch only when the user asked for it or agreed.",
      input: DISPATCH,
      call: async (args) => {
        const folder = str(args.folder).trim();
        const prompt = str(args.prompt);
        if (folder.length === 0) return "Not dispatched: it needs a folder.";
        if (prompt.trim().length === 0) return "Not dispatched: it needs a prompt.";
        const answer = await api.hub.dispatch(folder, prompt, str(args.agent), str(args.resume), str(args.task), str(args.worker));
        if (!answer.ok || answer.pid <= 0) {
          const why = answer.why === "no hub" ? "no hub answers; start one with lightcode --hub" : answer.why.length > 0 ? answer.why : "the hub refused it";
          return "Not dispatched to " + folder + ": " + why + ".";
        }
        return "Dispatched to " + folder + " as pid " + String(answer.pid) + ". Attach with lightcode --attach " + String(answer.pid) + ".";
      },
    });

  },
});

export {};
