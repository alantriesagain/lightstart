// The folder's sessions with the agent: one row each, newest first (the title, ● for the chat's,
// when it was last used and how large it is), opened as a dropdown from the status bar's title, F4
// or /resume. Enter opens a session here, in place of the chat's; t opens it in a new terminal
// window (tmux, guake or the terminal found; "terminal" in the plugin's section or
// LIGHTCODE_TERMINAL names one, false turns it off); the first row starts a new session. Titles:
// the agent's own, else a short one Claude writes after a Claude Code session's first turn and for
// untitled ones as they are listed (at most 8 a listing), /rename to set one, /title to ask again;
// they are kept in the project's .lightcode/, and one the user gave is not replaced. Its section of
// config.json: { "titles": true, "titleModel": "haiku", "terminal": "" }.

interface Listed extends harness.SessionSummary {
  /** The title shown: lightcode's, else Claude Code's, else the first prompt cut short. */
  title: string;
}

/** Untitled sessions a listing asks Claude to name, newest first. */
const TITLES_PER_LISTING = 8;
const NEW = "__new__";

const ago = (ms: number): string => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return String(Math.floor(s / 60)) + " min ago";
  if (s < 86400) return String(Math.floor(s / 3600)) + " h ago";
  return String(Math.floor(s / 86400)) + " days ago";
};

const size = (bytes: number): string => (bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : String(Math.max(1, Math.round(bytes / 1024))) + " KB");

const untitled = (s: harness.SessionSummary): boolean => s.storedTitle.length === 0 && s.agentTitle.length === 0;

/** `s` quoted for sh. */
const q = (s: string): string => "'" + s.replace(/'/g, "'\\''") + "'";

/** The shell command that opens `run` (a command line) in a new window of terminal `term`, in folder `dir`. */
const launchIn = (term: string, run: string, dir: string): string => {
  const base = term.includes("/") ? term.slice(term.lastIndexOf("/") + 1) : term;
  if (base === "tmux") return "tmux new-window -c " + q(dir) + " " + q(run);
  if (base === "guake") return "guake -n " + q(dir) + " -e " + q(run);
  if (base === "gnome-terminal") return "gnome-terminal --working-directory=" + q(dir) + " -- sh -c " + q(run);
  if (base === "kitty") return "kitty --directory " + q(dir) + " sh -c " + q(run);
  if (base === "wezterm") return "wezterm start --cwd " + q(dir) + " -- sh -c " + q(run);
  if (base === "alacritty") return "alacritty --working-directory " + q(dir) + " -e sh -c " + q(run);
  if (base === "foot") return "foot -D " + q(dir) + " sh -c " + q(run);
  if (base === "konsole") return "konsole --workdir " + q(dir) + " -e sh -c " + q(run);
  return q(term) + " -e sh -c " + q("cd " + q(dir) + " && " + run);
};

harness.plugin({
  id: "sessions",
  defaults: () => ({ titles: true, titleModel: "haiku", terminal: "" }),
  activate(api) {
    const u = harness.util;
    const settings = (api.settings.section() ?? {}) as { titles?: unknown; titleModel?: unknown; terminal?: unknown };
    api.titles.configure(settings.titles !== false, typeof settings.titleModel === "string" ? settings.titleModel : "");
    let list: Listed[] = [];
    let current = api.agent.sessionId();
    /** The terminal a session opens in a new window of ("" for none). */
    let terminal = "";
    let seenAgent = api.agent.info().id;

    const titleOf = (s: harness.SessionSummary): string => {
      if (s.storedTitle.length > 0) return s.storedTitle;
      if (s.agentTitle.length > 0) return s.agentTitle;
      return u.clip(s.firstPrompt.replace(/\s+/g, " ").trim(), 50);
    };

    /** The list again, with their shown titles; Claude names a few untitled ones meanwhile. */
    const refresh = (): void => {
      let asked = 0;
      list = api.sessions.list().map((s) => {
        if (asked < TITLES_PER_LISTING && untitled(s) && api.titles.request(s.id, s.firstPrompt, "")) asked++;
        return { ...s, title: titleOf(s) };
      });
      current = api.agent.sessionId();
    };

    const resume = (s: Listed | undefined): void => {
      if (s === undefined) return;
      api.agent.resume(s.id, s.title);
      if (untitled(s)) api.titles.request(s.id, s.firstPrompt, "");
      api.chat.showChat();
      api.actions.focus("chat");
      api.tell("resumed " + (s.title.length > 0 ? u.clip(s.title.replace(/\s+/g, " "), 40) : s.id));
    };

    /** Open `s` in a new terminal window running lightcode on it. */
    const openTerminal = (s: Listed | undefined): void => {
      if (s === undefined) return;
      if (terminal.length === 0) return api.tell("no terminal to open it in: set \"terminal\" in the plugin's section of config.json, or LIGHTCODE_TERMINAL");
      if (s.id === current) return api.tell("the chat has this session open");
      const dir = s.cwd.length > 0 ? s.cwd : api.fs.env("PWD");
      const argv = [api.fs.executable(), "--dir", dir];
      const agent = s.recorded && s.agent.length > 0 ? s.agent : api.agent.info().id;
      if (agent !== "claude") argv.push("--agent", agent);
      argv.push("--resume", s.id);
      const run = argv.map(q).join(" ");
      const launch = launchIn(terminal, run, dir) + " </dev/null >/dev/null 2>&1";
      const command = "if command -v setsid >/dev/null 2>&1; then setsid -f " + launch + "; else (" + launch + " &); fi";
      api.process.run(command, "", 5000).then((r) => {
        if (r.code === 0) api.tell("opened in a new " + (terminal.includes("/") ? terminal.slice(terminal.lastIndexOf("/") + 1) : terminal) + " window: " + (s.title.length > 0 ? u.clip(s.title.replace(/\s+/g, " "), 40) : s.id));
        else api.tell("could not open a terminal (" + String(r.code) + "): " + (r.err.trim().length > 0 ? u.clip(r.err.trim(), 80) : command));
        api.note("terminal: " + command + " -> " + String(r.code) + " " + r.err.trim());
      });
    };

    /** Open a session again by its id (a prefix of it) or by its title. */
    const resumeNamed = (wanted: string): void => {
      refresh();
      const text = wanted.trim();
      if (text.length === 0) return openSessions();
      const s = list.find((x) => x.id === text || x.id.startsWith(text) || x.title === text || (x.title.length > 0 && x.title.toLowerCase().includes(text.toLowerCase())));
      if (s === undefined) return api.tell("no session here matches " + quote(text));
      resume(s);
    };

    /** The dropdown: New session first, then the sessions newest first; Enter opens, t opens a terminal. */
    const openSessions = (): void => {
      refresh();
      const items: { value: string; label: string; detail: string }[] = [
        { value: NEW, label: "New session", detail: list.length === 0 ? "no sessions in this folder yet" : "start a new one" },
      ];
      const chosen = api.agent.info().id;
      for (const s of list) {
        const title = (s.title.length > 0 ? s.title : "(untitled)").replace(/\s+/g, " ");
        // A record of another agent says which one it is; resuming it switches to that agent.
        const tag = s.recorded && s.agent.length > 0 && s.agent !== chosen ? "[" + s.agent + "] " : "";
        const from = s.recorded ? "" : " · from the agent";
        items.push({ value: s.id, label: (s.id === current ? "● " : "") + tag + title, detail: ago(s.mtimeMs) + (s.size > 0 ? " · " + size(s.size) : "") + from });
      }
      void api.ui.choose({ title: "Sessions", at: "dropdown", filter: true, keys: ["t"], items }).then((picked) => {
        if (picked.key === "" || picked.value.length === 0) return;
        if (picked.value === NEW) {
          if (picked.key === "enter") api.commands.run("/new");
          return;
        }
        const s = list.find((x) => x.id === picked.value);
        if (s === undefined) return;
        if (picked.key === "t") openTerminal(s);
        else if (picked.key === "enter") resume(s);
      });
    };

    /** The terminal sessions open in: the one named in the section or LIGHTCODE_TERMINAL, tmux or guake when inside them, else the first found on a display. */
    const findTerminal = (): void => {
      const chosen = settings.terminal;
      if (chosen === false || chosen === "none") return;
      if (typeof chosen === "string" && chosen.length > 0) {
        terminal = chosen;
        return;
      }
      const named = api.fs.env("LIGHTCODE_TERMINAL");
      if (named.length > 0) {
        terminal = named;
        return;
      }
      if (api.fs.env("TMUX").length > 0) {
        terminal = "tmux";
        return;
      }
      if (api.fs.env("GUAKE_TAB_UUID").length > 0) {
        terminal = "guake";
        return;
      }
      if (api.fs.env("DISPLAY").length === 0 && api.fs.env("WAYLAND_DISPLAY").length === 0) return;
      const preferred = api.fs.env("TERMINAL");
      api.process.run("command -v " + (preferred.length > 0 ? q(preferred) + " " : "") + "x-terminal-emulator gnome-terminal kitty alacritty wezterm foot konsole xterm 2>/dev/null | head -n 1", "", 2000).then((r) => {
        const found = r.out.trim().split("\n")[0] ?? "";
        if (found.length > 0) terminal = found;
      });
    };
    findTerminal();

    api.titles.onTitle((id, title) => {
      const kept = api.store.session(id);
      if (kept !== null && kept.titleBy === "user") return;
      api.store.updateSession(id, { title, titleBy: "claude" });
      api.note("title " + id + ": " + title);
      if (api.agent.sessionId() === id) api.agent.setTitle(title);
      for (const s of list)
        if (s.id === id) {
          s.storedTitle = title;
          s.title = title;
        }
    });

    api.on("conversationChanged", () => {
      const agent = api.agent.info().id;
      if (agent !== seenAgent) {
        // Another agent: its own sessions, read when the list opens.
        seenAgent = agent;
        list = [];
      }
      current = api.agent.sessionId();
    });

    api.commands.add({ name: "/resume", usage: "[session]", help: "the folder's sessions (also F4)", run: resumeNamed });
    api.commands.add({
      name: "/rename",
      usage: "<title>",
      help: "name this session",
      run: (title) => {
        if (title.length === 0) return api.tell("/rename <title>");
        const id = api.agent.sessionId();
        if (id.length === 0) return api.tell("send a message first: the session has no id yet");
        api.store.updateSession(id, { title, titleBy: "user" });
        api.agent.setTitle(title);
        api.tell("renamed: " + title);
      },
    });
    api.commands.add({
      name: "/title",
      help: "ask Claude for a new title",
      run: () => {
        if (api.agent.info().id !== "claude") return api.tell(api.agent.info().name + " titles its own sessions");
        const id = api.agent.sessionId();
        const first = api.agent.firstExchange();
        if (id.length === 0 || !api.titles.request(id, first.prompt, first.reply, true)) api.tell("nothing to name yet");
        else api.tell("asking Claude for a title");
      },
    });
    api.keys.action({
      id: "sessions.toggle",
      key: "f4",
      run: () => {
        openSessions();
        return true;
      },
    });
  },
});

/** `s` in quotes, for a message. */
const quote = (s: string): string => "\"" + s + "\"";

export {};
