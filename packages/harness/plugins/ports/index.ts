// Previews of servers an agent starts on a worker (REMOTE.md, "Previews"): while the session's agent
// runs on a device, the `Port` tool forwards a port on that device to the loopback here and answers
// the URL to open. The section's `ports` list is forwarded when a device session starts and closed
// when it clears ({ "plugins": { "ports": { "ports": [5173] } } }).

const { num } = harness.util;

const portsOf = (section: unknown): number[] => {
  const out: number[] = [];
  const list = Array.isArray(section) ? section : section !== null && typeof section === "object" ? (section as { ports?: unknown }).ports : null;
  if (!Array.isArray(list)) return out;
  for (const v of list) {
    const n = typeof v === "number" ? v : Number(v);
    if (Number.isInteger(n) && n > 0 && n <= 65535 && out.indexOf(n) < 0) out.push(n);
  }
  return out;
};

harness.plugin({
  id: "ports",
  defaults: () => ({ ports: [] }),
  activate(api) {
    const configured = portsOf(api.settings.section());
    let device = "";
    let openedDevice = "";
    let opened: number[] = [];
    let listing = false;

    const closeOpened = async (): Promise<void> => {
      const d = openedDevice;
      const list = opened;
      opened = [];
      openedDevice = "";
      if (d.length === 0) return;
      for (const p of list) {
        try {
          await api.devices.unforward(d, p);
        } catch {}
      }
    };

    const tool = {
      name: "Port",
      category: "device",
      description:
        "Forward a port a server you started on the device listens on to this machine's loopback, and answer the URL to open here. The user approves it unless a grant covers the device.",
      input: { type: "object", properties: { port: { type: "number", description: "The port on the machine where you run." } }, required: ["port"] },
      call: async (args: Record<string, unknown>): Promise<string> => {
        const port = num(args.port);
        if (!Number.isInteger(port) || port <= 0 || port > 65535) return "It needs a port from 1 to 65535.";
        const current = api.state.info().lightcode.device;
        if (current.length === 0) return "No device session is running; a port is forwarded only from the device the agent runs on.";
        const local = await api.devices.forward(current, port, 0);
        return "http://127.0.0.1:" + String(local);
      },
    };

    const sync = (): void => {
      const next = api.state.info().lightcode.device;
      if (next === device) return;
      const prev = device;
      device = next;
      if (next.length === 0 && listing) {
        api.tools.remove("Port");
        listing = false;
      } else if (next.length > 0 && !listing) {
        api.tools.add(tool);
        listing = true;
      }
      if (prev.length > 0) void closeOpened();
      if (next.length > 0 && configured.length > 0) {
        void (async (): Promise<void> => {
          for (const p of configured) {
            if (device !== next) return;
            try {
              await api.devices.forward(next, p, 0);
              if (device !== next) return;
              opened.push(p);
              openedDevice = next;
            } catch {}
          }
        })();
      }
    };

    sync();
    api.on("conversationChanged", sync);
  },
});

export {};
