// The session's subagents: the Agents tab of the tools column, one row each in the order they were
// called (● running, done, failed or interrupted, its kind and its task, then the tool it is
// using or what it reported), its link's badge the number running. A press or Enter shows one's
// steps in the code column (Esc goes back to the file). The list follows the conversation, at
// most every 200 ms. The tree is the core's: it owns the cursor and the keys.

const T = harness.theme;
const DIM = T.dim;
const MARKS: Record<string, string> = { running: T.warn, done: T.ok, failed: T.bad, interrupted: T.dim };
/** The list is read again at most this often as the conversation changes. */
const REFRESH_MS = 200;

harness.plugin({
  id: "agents",
  activate(api) {
    let agents: harness.Agent[] = [];
    let pending = false;

    const read = (): void => {
      agents = api.agent.agents();
      panel.refresh();
    };
    /** Read again soon: the conversation changes many times a second while Claude works. */
    const soon = (): void => {
      if (pending) return;
      pending = true;
      api.after(REFRESH_MS, () => {
        pending = false;
        read();
      });
    };

    const open = (id: string): void => {
      const a = agents.find((x) => x.id === id);
      if (a === undefined) return;
      api.detail.openAgent(a.id);
      api.actions.focus("code");
    };

    const running = (): number => agents.filter((a) => a.status === "running").length;

    const labelOf = (a: harness.Agent): string => {
      const title = (a.type.length > 0 ? a.type + " " : "") + a.description;
      return title.length > 0 ? title : "(no task)";
    };

    const noteOf = (a: harness.Agent): string => {
      const what = a.status === "running" ? (a.lastTool.length > 0 ? "↳ " + a.lastTool : "starting") : a.summary.replace(/\s+/g, " ").trim();
      return what.length > 0 ? a.status + " · " + what : a.status;
    };

    const panel = api.ui.panel({
      id: "agents",
      title: "Agents",
      column: "tools",
      order: 2,
      width: (cols) => Math.max(32, Math.min(44, Math.floor(cols / 7))),
      nodes: () => {
        if (agents.length === 0) return [{ id: "empty", label: "No subagents in this session.", fg: DIM, enabled: false }];
        return agents.map((a) => ({
          id: a.id,
          label: labelOf(a),
          detail: noteOf(a),
          mark: "●",
          markFg: MARKS[a.status] ?? DIM,
        }));
      },
      activate: (id) => {
        if (id !== "empty") open(id);
      },
      info: () => [{ text: " " + String(agents.length) + (agents.length === 1 ? " subagent" : " subagents") + (running() > 0 ? " · " + String(running()) + " running" : ""), fg: DIM }],
      badge: () => (running() > 0 ? [{ text: String(running()), fg: T.warn }] : agents.length > 0 ? [{ text: String(agents.length), fg: DIM }] : []),
      shown: () => read(),
    });

    api.on("conversationChanged", soon);
    read();
  },
});

export {};
