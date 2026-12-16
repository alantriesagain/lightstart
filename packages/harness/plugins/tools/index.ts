// The Tools tab of the tools column beside the chat: Claude's tool calls under the message each
// answers, each with where it stands and its clock, drawn by the core's tools widget. A press or
// Enter shows a call whole in the code column; the chat's "· N tools" lines show their calls here.
// Beside it the Available tab: the tools the agent has, its own first, then each MCP server's
// (lightcode's own tools among them) with where the server stands, as the agent's plugin says; a
// tool the mode denies, limits or asks for says so, and one called says how many times; a press on
// a tool says all of it in the status bar. While a subagent tab is shown, it names that subagent
// and its task and says it does not report its tools.

type Node = harness.PanelNode;

const T = harness.theme;
const DIM = T.dim;
/** The list is read again at most this often as the conversation changes. */
const REFRESH_MS = 200;

/** What the mode lets a tool do, as its row says it. */
const accessNote = (t: { access: string; scope: string }): string => (t.access === "denied" ? "denied" : t.access === "asks" ? "asks" : t.access === "limited" ? "only " + t.scope : "");

harness.plugin({
  id: "tools",
  activate(api) {
    api.widgets.tools({ title: "Tools", order: 0 });

    let roots: Node[] = [];
    let kids = new Map<string, Node[]>();
    let toolIndex = new Map<string, { name: string; server: string; access: string; scope: string; calls: number }>();
    /** The groups the core closed: a refresh keeps them closed. */
    const folded = new Set<string>();
    let count = 0;
    let used = 0;
    let pending = false;

    /** A tool's node: its name, what the mode makes of it, and its calls this session. */
    const toolNode = (t: { name: string; server: string; access: string; scope: string; calls: number }): Node => {
      const id = "tool:" + t.server + "\n" + t.name;
      toolIndex.set(id, t);
      return { id, label: t.name, detail: accessNote(t), dim: t.access === "denied", mark: t.calls > 0 ? "×" + String(t.calls) : "", markFg: DIM };
    };

    /** The agent's tools as groups: its own, then each MCP server's, a server without tools (yet) a header alone. */
    const read = (): void => {
      const tab = api.detail.activeTab();
      roots = [];
      kids = new Map();
      toolIndex = new Map();
      if (tab.kind === "agent") {
        // A subagent reports no tool list, so name it and say so rather than show the main agent's.
        const agent = api.agent.agents().find((a) => a.id === tab.id);
        if (agent === undefined) roots.push({ id: "note:missing", label: "This subagent is not in this session.", enabled: false, dim: true });
        else {
          roots.push({ id: "subagent:type", label: agent.type, detail: "subagent" });
          if (agent.description.length > 0) roots.push({ id: "subagent:description", label: agent.description });
          roots.push({ id: "subagent:note", label: "This subagent does not report its tools.", enabled: false, dim: true });
        }
        count = 0;
        used = 0;
        panel.refresh();
        return;
      }
      const got = api.agent.tools();
      const name = api.agent.info().name;
      // The servers the agent was given, and any a tool names that it did not list.
      const servers = got.servers.map((s) => s.name);
      for (const t of got.tools) if (t.server.length > 0 && !servers.includes(t.server)) servers.push(t.server);
      if (!got.known) roots.push({ id: "note:known", label: "Known once " + name + " starts.", enabled: false, dim: true });
      else {
        const ownId = "group:own";
        roots.push({ id: ownId, label: name, detail: got.ownKnown ? "" : "lists none of its own", folder: true, open: !folded.has(ownId) });
        const own: Node[] = [];
        for (const t of got.tools) if (t.server.length === 0) own.push(toolNode(t));
        kids.set(ownId, own);
        for (const server of servers) {
          const status = got.servers.find((s) => s.name === server)?.status ?? "";
          const id = "group:mcp:" + server;
          roots.push({ id, label: server, detail: "MCP" + (status.length > 0 && status !== "connected" ? " · " + status : ""), folder: true, open: !folded.has(id) });
          const list: Node[] = [];
          for (const t of got.tools) if (t.server === server) list.push(toolNode(t));
          kids.set(id, list);
        }
      }
      count = got.tools.length;
      used = got.tools.filter((t) => t.calls > 0).length;
      panel.refresh();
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

    const panel = api.ui.panel({
      id: "available",
      title: "Available",
      column: "tools",
      order: 1,
      width: (cols) => Math.max(32, Math.min(44, Math.floor(cols / 7))),
      nodes: (parent) => (parent === "" ? roots : kids.get(parent) ?? []),
      activate: (id) => {
        const t = toolIndex.get(id);
        if (t === undefined) return;
        api.tell(t.name + " (" + (t.server.length > 0 ? t.server : api.agent.info().name) + ")" + (accessNote(t).length > 0 ? ": " + accessNote(t) : "") + (t.calls > 0 ? " · called " + String(t.calls) + (t.calls === 1 ? " time" : " times") + " this session" : ""));
      },
      toggle: (id, open) => {
        if (open) folded.delete(id);
        else folded.add(id);
      },
      info: () => [{ text: " " + String(count) + (count === 1 ? " tool" : " tools") + (used > 0 ? " · " + String(used) + " used" : ""), fg: DIM }],
      badge: () => (count > 0 ? [{ text: String(count), fg: DIM }] : []),
      shown: () => read(),
    });

    api.on("conversationChanged", soon);
    api.on("fileShown", soon);
    read();
  },
});

export {};
