// The Sessions menu inside lightcode --home: the hub starts every child with LIGHTCODE_IN_HOME=1, so
// a session the user watches in home offers the other sessions from its own menu bar. Rows group by
// project, mark this session (●) and any session waiting for the user (!), and choosing one writes
// the private OSC home reads (ESC ] 7737 ; show ; <key> BEL) to the terminal. A session with a device
// shows its worker after the title, and after the sessions a Workers section lists the hub's workers.
// After the sessions, two
// rows start one: here, in this session's folder, or in a folder the user types into the composer
// with /dispatch. Refreshed every few seconds from the hub's live list. Without the variable the
// plugin does nothing.

const MENU = "Sessions";
const OSC_SHOW = 7737;
const NEW_HERE = "home-sessions.new-here";
const NEW_IN = "home-sessions.new-in";
const OVERVIEW_ACTION = "home-sessions.overview";

/** The last path part of a folder, for a project the records do not name. */
const folderName = (folder: string): string => {
  const cut = Math.max(folder.lastIndexOf("/"), folder.lastIndexOf("\\"));
  return cut >= 0 ? folder.slice(cut + 1) : folder;
};

/** `folder` as typed: `~` and `~/x` from home, anything else relative from `base`. */
const expand = (folder: string, base: string, home: string): string => {
  if (folder === "~") return home;
  if (folder.startsWith("~/")) return home + folder.slice(1);
  if (folder.startsWith("/")) return folder;
  return base + "/" + folder;
};

/** A project id's name from the records, or the id itself. */
const namesOf = (api: harness.Api): Map<string, string> => {
  const names = new Map<string, string>();
  for (const p of api.records.projects()) names.set(p.id, p.name.length > 0 ? p.name : p.id);
  return names;
};

/** A session's key: the hub's, else its pid as text. */
const targetOf = (l: harness.LiveSession): string => (l.key.length > 0 ? l.key : String(l.pid));

/** The worker a live session has a device for, by id: the device field a newer build answers ("" before it). */
const deviceOf = (l: harness.LiveSession): string => {
  const device = (l as unknown as { device?: string }).device;
  return typeof device === "string" ? device : "";
};

/** The id lightcode's own agent had before it became the light agent, as old workers still report it. */
const agentId = (id: string): string => {
  if (id === "harness") return "light-agent";
  if (id.startsWith("harness@")) return "light-agent@" + id.slice("harness@".length);
  if (id.startsWith("harness:")) return "light-agent:" + id.slice("harness:".length);
  return id;
};

/** The agents a worker can run: the ones logged in, and the light agent with its providers. */
const agentsOf = (w: harness.Worker): string => {
  const parts: string[] = [];
  for (const a of w.agents) {
    if (agentId(a.id) === "light-agent") {
      parts.push(w.providers.length > 0 ? "light agent(" + w.providers.join(", ") + ")" : "light agent");
      continue;
    }
    if (a.login) parts.push(a.id);
  }
  return parts.length > 0 ? parts.join(", ") : "no agents";
};

/** A worker's line in the menu: its name, the agents it runs and its load. */
const workerLine = (w: harness.Worker): string => {
  const load = w.load.length > 0 ? w.load[0] : 0;
  const short = String(Math.round(load * 100) / 100);
  return (w.name.length > 0 ? w.name : w.id) + " · " + agentsOf(w) + " · load " + short + "/" + String(w.cpus);
};

harness.plugin({
  id: "home-sessions",
  activate(api) {
    if (api.fs.env("LIGHTCODE_IN_HOME") !== "1") return;
    let refreshing = false;

    /** Write home's private sequence: show the session `target`, then focus `column` in it. */
    const show = (target: string, column = ""): boolean => {
      const suffix = column.length > 0 ? ";" + column : "";
      api.ui.write("\x1b]" + String(OSC_SHOW) + ";show;" + target + suffix + "\x07");
      return true;
    };

    /** The folder this session is in, where a relative /dispatch path starts. */
    const here = (): string => api.state.active().folder;

    /** Start a session in `folder` through the hub and show it at once. */
    const dispatchInto = (folder: string, prompt: string): void => {
      if (folder.length === 0) {
        api.tell("use /dispatch <folder> [first message]");
        return;
      }
      api.hub.dispatch(folder, prompt).then((answer) => {
        if (!answer.ok) {
          api.tell(answer.why.length > 0 ? answer.why : "no session started");
          return;
        }
        show(String(answer.pid));
        refresh();
      }).catch(() => {
        api.tell("no hub");
      });
    };

    api.keys.action({
      id: NEW_HERE,
      run: () => {
        dispatchInto(here(), "");
        return true;
      },
    });
    api.keys.action({
      id: NEW_IN,
      run: () => {
        api.composer.set(["/dispatch "], 0, 10);
        api.actions.focus("chat");
        return true;
      },
    });
    api.commands.add({
      name: "/dispatch",
      usage: "<folder> [first message]",
      help: "start a session in a folder, here or shown in home",
      run: (arg) => {
        const text = arg.trim();
        if (text.length === 0) {
          api.tell("use /dispatch <folder> [first message]");
          return;
        }
        const space = text.indexOf(" ");
        const typed = space < 0 ? text : text.slice(0, space);
        const prompt = space < 0 ? "" : text.slice(space + 1).trim();
        dispatchInto(expand(typed, here(), api.fs.home()), prompt);
      },
    });

    const refresh = (): void => {
      if (refreshing) return;
      refreshing = true;
      api.hub.live().then((live) => {
        api.hub.workers().then((workers) => {
          refreshing = false;
          const names = namesOf(api);
          const workerNames = new Map<string, string>();
          for (const w of workers) workerNames.set(w.id, w.name.length > 0 ? w.name : w.id);
          const agent = api.agent.info().id;
          const session = api.agent.sessionId();
          const own = session.length > 0 ? agent + "-" + session : "";
          const sorted = live.slice();
          sorted.sort((a: harness.LiveSession, b: harness.LiveSession): number => {
            const pa = names.get(a.project) ?? a.project;
            const pb = names.get(b.project) ?? b.project;
            if (pa !== pb) return pa < pb ? -1 : 1;
            const ta = a.title.length > 0 ? a.title : targetOf(a);
            const tb = b.title.length > 0 ? b.title : targetOf(b);
            return ta < tb ? -1 : ta > tb ? 1 : 0;
          });
          const rows: harness.MenuRow[] = [];
          let overview = "";
          for (const l of sorted) if (l.assistant) overview = targetOf(l);
          if (overview.length > 0) {
            api.keys.action({ id: OVERVIEW_ACTION, run: () => show(overview, "overview") });
            rows.push({ label: "Overview", action: OVERVIEW_ACTION, order: rows.length });
          }
          if (sorted.length > 0) rows.push({ label: "-", order: rows.length });
          let project = "";
          for (const l of sorted) {
            const name = l.project.length > 0 ? names.get(l.project) ?? l.project : folderName(l.folder);
            if (name !== project) {
              if (rows.length > 0 && rows[rows.length - 1].label !== "-") rows.push({ label: "-", order: rows.length });
              project = name;
            }
            const target = targetOf(l);
            const id = "home-sessions.show." + target;
            api.keys.action({ id, run: () => show(target) });
            const mark = (target === own ? "●" : " ") + (l.state === "waiting" ? "!" : " ");
            const title = l.title.length > 0 ? l.title : target;
            const device = deviceOf(l);
            const where = device.length > 0 ? " @" + (workerNames.get(device) ?? device) : "";
            rows.push({ label: mark + " " + name + " · " + title + where, action: id, order: rows.length });
          }
          if (rows.length > 0 && rows[rows.length - 1].label !== "-") rows.push({ label: "-", order: rows.length });
          if (workers.length > 0) {
            rows.push({ label: "Workers", order: rows.length });
            for (const w of workers) rows.push({ label: workerLine(w), order: rows.length });
            rows.push({ label: "-", order: rows.length });
          }
          rows.push({ label: "New session here", action: NEW_HERE, order: rows.length });
          rows.push({ label: "New session in…", action: NEW_IN, order: rows.length });
          api.ui.menus(MENU, rows);
        }).catch(() => {
          refreshing = false;
        });
      }).catch(() => {
        refreshing = false;
      });
    };

    api.every(3000, refresh);
    refresh();
  },
});
