// The skills the agent has, in the Skills tab of the files column, and the way to call one: the
// skills as the agent's plugin said them (the project's and the user's read from disk at launch,
// Claude Code's own once it starts, an ACP agent's from its entry's skills command), grouped by
// where each comes from (the project's, the user's, a
// plugin's, the agent's own), each with what its SKILL.md says it is for and how many times it ran
// this session; above them the session's skill runs, newest first (● running, done or failed, the
// calls the turn made after the skill and for how long), live while one runs. The sources and Runs
// are open folders of the core's tree. Enter or a press on a skill shows its SKILL.md in the code
// column, rendered as the chat renders markdown
// (a page about a bundled skill, which has none), and puts what calls it in the
// composer ("/name " for Claude Code; "Use the name skill: " for an agent whose skills are asked
// for in words), ready for arguments and Enter; `v` goes to the file alone; Enter on a run shows
// the call that loaded the skill. A run that ended is kept in the project's records, so each
// skill's row also says how many times it ran there across sessions, and a press says how many of
// those the user typed and how many the agent chose. Each skill Claude Code calls
// by a slash is a command here too, so the strip above the composer completes it with its
// description as "/" is typed; /skills shows the tab.

type Node = harness.PanelNode;

const T = harness.theme;
const DIM = T.dim;
const MARKS: Record<string, string> = { running: T.warn, done: T.ok, failed: T.bad, stopped: T.dim };
/** The list is read again at most this often as the conversation changes. */
const REFRESH_MS = 200;
/** The sources' order: the project's first, then the user's, then each plugin's by name, then the agent's own. */
const SOURCE_RANK: Record<string, number> = { project: 0, user: 1, "built-in": 3 };

type Skill = { name: string; description: string; source: string; path: string; command: string };
type SkillRun = { name: string; callId: string; state: string; startedMs: number; endedMs: number; calls: number };
type Usage = { name: string; runs: number; typed: number; failed: number; lastMs: number };

const sourceRank = (source: string): number => SOURCE_RANK[source] ?? 2;

harness.plugin({
  id: "skills",
  activate(api) {
    const u = harness.util;
    let skills: Skill[] = [];
    let runs: SkillRun[] = [];
    let known = false;
    /** The list is what the agent's plugin found on disk, before the agent said. */
    let partial = false;
    /** The folders the core has closed (a source, or Runs): a refresh keeps them closed. */
    const folded = new Set<string>();
    /** The skills and runs by node id, filled by rebuild, for the node the core activates. */
    let skillIndex = new Map<string, Skill>();
    let runIndex = new Map<string, SkillRun>();
    let pending = false;
    /** The skill commands this plugin registered, by name, and the list they were made from. */
    let registered: string[] = [];
    let registeredFrom = "";
    /** Each skill's runs across the project's sessions, and the ended runs kept this process (session and run). */
    let usage = new Map<string, Usage>();
    const kept = new Set<string>();

    const agentName = (): string => api.agent.info().name;
    const running = (): number => runs.filter((r) => r.state === "running").length;
    /** What calling `s` from the composer is: its command and a space, else a sentence to finish. */
    const callText = (s: Skill): string => (s.command.length > 0 ? s.command + " " : "Use the " + s.name + " skill: ");

    /** The skill commands follow the list: one per skill called by a slash whose name no other plugin owns; those gone are dropped. */
    const syncCommands = (): void => {
      const from = skills.map((s) => s.command + "\t" + s.description).join("\n");
      if (from === registeredFrom) return;
      registeredFrom = from;
      const owners = new Map<string, string>();
      for (const c of api.state.commands()) owners.set(c.name, c.owner);
      const wanted = skills.filter((s) => s.command.startsWith("/") && (owners.get(s.command) ?? api.id) === api.id);
      for (const name of registered) if (!wanted.some((s) => s.command === name)) api.commands.remove(name);
      for (const s of wanted) {
        if (registered.includes(s.command)) continue;
        const command = s.command;
        api.commands.add({
          name: command,
          usage: "[args]",
          help: s.description.length > 0 ? s.description : "a skill of " + agentName(),
          run: (arg) => {
            const r = api.agent.send(command + (arg.length > 0 ? " " + arg : ""));
            if (r.error.length > 0) api.tell(r.error);
          },
        });
      }
      registered = wanted.map((s) => s.command);
    };

    /** A skill's node id and a run's: the source and name, the call or when it started. */
    const skillId = (s: Skill): string => "skill:" + s.source + "\n" + s.name;
    const runId = (r: SkillRun, i: number): string => "run:" + (r.callId.length > 0 ? r.callId : "typed:" + String(r.startedMs)) + "\n" + String(i);

    /** The sources in the tab's order: the project's first, then the user's, each plugin's, the agent's own. */
    const sources = (): string[] => {
      const out: string[] = [];
      for (const s of skills) if (!out.includes(s.source)) out.push(s.source);
      out.sort((a, b) => sourceRank(a) - sourceRank(b) || a.localeCompare(b));
      return out;
    };

    /** A skill's second part: what its SKILL.md says it is for, then its runs here (this session's, the project's). */
    const skillDetail = (s: Skill): string => {
      const times = runs.filter((r) => r.name === s.name).length;
      const total = usage.get(s.name)?.runs ?? 0;
      const tail = (times > 0 ? "×" + String(times) + (total > 0 ? " · " : "") : "") + (total > 0 ? String(total) + (total === 1 ? " run" : " runs") : "");
      return s.description + (tail.length > 0 ? "  " + tail : "");
    };

    const rebuild = (): void => {
      skillIndex = new Map();
      runIndex = new Map();
      for (const s of skills) skillIndex.set(skillId(s), s);
      for (let i = 0; i < runs.length; i++) runIndex.set(runId(runs[i], i), runs[i]);
    };

    /** The tab's tree: Runs and each source a folder (open unless the core closed it), their runs and skills the leaves. */
    const nodes = (parent: string): Node[] => {
      const name = agentName();
      if (parent === "") {
        const out: Node[] = [];
        if (!known) {
          out.push({ id: "note:known", label: "Known once " + name + " starts.", enabled: false, dim: true });
          return out;
        }
        if (runs.length > 0) out.push({ id: "runs", label: "Runs", detail: running() > 0 ? String(running()) + " running" : "", folder: true, open: !folded.has("runs") });
        if (skills.length === 0 && !partial) out.push({ id: "note:empty", label: name, detail: "lists no skills", enabled: false, dim: true });
        for (const source of sources()) out.push({ id: "src:" + source, label: source.length > 0 ? source : name, folder: true, open: !folded.has("src:" + source) });
        if (partial) out.push({ id: "note:partial", label: "More once " + name + " starts.", enabled: false, dim: true });
        return out;
      }
      if (parent === "runs") {
        const out: Node[] = [];
        const now = Date.now();
        for (let i = runs.length - 1; i >= 0; i--) {
          const r = runs[i];
          out.push({ id: runId(r, i), label: "● " + r.name, detail: runNote(r, now), fg: MARKS[r.state] ?? DIM, bold: r.state === "running" });
        }
        return out;
      }
      if (parent.startsWith("src:")) {
        const source = parent.slice(4);
        return skills.filter((s) => s.source === source).map((s) => ({ id: skillId(s), label: s.name, detail: skillDetail(s) }));
      }
      return [];
    };

    const read = (): void => {
      const got = api.agent.skills();
      known = got.known;
      partial = got.partial;
      skills = got.skills;
      runs = got.runs;
      keep();
      syncCommands();
      rebuild();
      panel.refresh();
    };
    /** Each run that ended goes into the project's records once, then the totals are read again. */
    const keep = (): void => {
      const session = api.agent.sessionId();
      if (session.length > 0)
        for (const r of runs) {
          if (r.state === "running") continue;
          const key = session + ":" + (r.callId.length > 0 ? r.callId : "typed:" + String(r.startedMs)) + ":" + r.state;
          if (kept.has(key)) continue;
          if (api.store.saveSkillRun({ skill: r.name, callId: r.callId, state: r.state, startedMs: r.startedMs, endedMs: r.endedMs, calls: r.calls })) kept.add(key);
        }
      usage = new Map(api.store.skillUsage().map((x) => [x.name, x]));
    };

    /** What the project's records say of skill `name`: its runs, typed and chosen, and the last ("" for none). */
    const usageNote = (name: string): string => {
      const x = usage.get(name);
      if (x === undefined || x.runs === 0) return "not run in this project yet";
      const parts = [String(x.runs) + (x.runs === 1 ? " run" : " runs") + " in this project", String(x.typed) + " typed", String(x.runs - x.typed) + " chosen by the agent"];
      if (x.failed > 0) parts.push(String(x.failed) + " failed");
      if (x.lastMs > 0) parts.push("last " + u.elapsed(Math.max(0, Date.now() - x.lastMs)) + " ago");
      return parts.join(" · ");
    };

    /** Read again soon: the conversation changes many times a second while the agent works. */
    const soon = (): void => {
      if (pending) return;
      pending = true;
      api.after(REFRESH_MS, () => {
        pending = false;
        read();
      });
    };

    /** The run's second part: where it stands, the calls after the skill, and how long it has taken or took. */
    const runNote = (r: SkillRun, now: number): string => {
      const ms = r.startedMs > 0 ? (r.endedMs > 0 ? r.endedMs : now) - r.startedMs : -1;
      const parts = [r.state, String(r.calls) + (r.calls === 1 ? " call" : " calls")];
      if (ms >= 0) parts.push(u.elapsed(ms));
      if (r.callId.length === 0) parts.push("typed");
      return parts.join(" · ");
    };

    /** Put what calls the skill in the composer, the caret after it, and say what Enter does (and that a bundled skill has no file to show). */
    const compose = (s: Skill): void => {
      const text = callText(s);
      api.composer.set([text], 0, u.graphemes(text).length);
      api.actions.focus("chat");
      api.tell((s.command.length > 0 ? "Enter sends " + s.command + " to " + agentName() : "say what " + s.name + " should do, then Enter") + " · " + usageNote(s.name));
    };

    /** A SKILL.md without its frontmatter (the name and description between the first two `---` lines, which the tab shows already). */
    const body = (text: string): string => {
      if (!text.startsWith("---")) return text;
      const end = text.indexOf("\n---", 3);
      return end < 0 ? text : text.slice(end + 4).replace(/^\s*\n/, "");
    };
    /** Show the skill's SKILL.md in the code column, rendered as the chat renders markdown (a page about a bundled skill, which has none); false when its file cannot be read. */
    const view = (s: Skill): boolean => {
      const name = agentName();
      if (s.path.length === 0) {
        const page = ["# " + s.name, "", "Built into " + name + ": no file to show."];
        if (s.description.length > 0) page.push("", s.description);
        page.push("", s.command.length > 0 ? "`" + s.command + "` in the composer calls it." : "Ask " + name + " for it in words.");
        api.detail.markdown(s.name + " · built into " + name, page.join("\n"));
        return true;
      }
      const text = api.fs.text(s.path);
      if (text === null) {
        api.tell("cannot read " + s.path);
        return false;
      }
      const relative = api.actions.relative(s.path);
      api.detail.markdown(s.name + " · " + (relative.length > 0 ? relative : s.path), body(text));
      return true;
    };

    const panel = api.ui.panel({
      id: "skills",
      title: "Skills",
      order: 4,
      width: (cols) => Math.max(32, Math.min(48, Math.floor(cols / 6))),
      nodes,
      activate: (id) => {
        const s = skillIndex.get(id);
        if (s !== undefined) {
          view(s);
          compose(s);
          return;
        }
        const r = runIndex.get(id);
        if (r === undefined) return;
        if (r.callId.length > 0) {
          api.detail.openCall(r.callId);
          api.actions.focus("code");
        } else api.tell(r.name + " was typed as a command: " + runNote(r, Date.now()));
      },
      toggle: (id, open) => {
        if (open) folded.delete(id);
        else folded.add(id);
      },
      info: () => [{ text: " " + String(skills.length) + (skills.length === 1 ? " skill" : " skills") + (runs.length > 0 ? " · " + String(runs.length) + (runs.length === 1 ? " run" : " runs") : "") + (running() > 0 ? " · " + String(running()) + " running" : ""), fg: DIM }],
      badge: () => (running() > 0 ? [{ text: String(running()), fg: T.warn }] : skills.length > 0 ? [{ text: String(skills.length), fg: DIM }] : []),
      shown: () => {
        read();
      },
    });

    api.keys.action({
      id: "skills.view",
      scope: "skills",
      help: "goes to its file",
      key: "char:v",
      run: () => {
        const s = skillIndex.get(panel.cursor());
        if (s === undefined) return false;
        if (view(s)) api.actions.focus("code");
        return true;
      },
    });
    api.commands.add({
      name: "/skills",
      help: "the agent's skills, in the Skills tab",
      run: () => {
        read();
        api.actions.showPanel("skills");
        api.actions.focus("side");
        api.tell(known ? String(skills.length) + (skills.length === 1 ? " skill" : " skills") + " of " + agentName() + (skills.some((s) => s.command.length > 0) ? ": type / in the composer to complete one" : ": ask for one in words") : "known once " + agentName() + " starts");
      },
    });

    api.on("conversationChanged", soon);
    // The clocks of the runs in progress.
    api.every(1000, () => {
      if (running() > 0) panel.refresh();
    });
    read();
  },
});

export {};
