// The devices tools for every agent (DEVICES.md): the list, a shell line on a device, copying files
// to or from it, and copying the session's project to an SSH device with rsync. Each call that acts
// on a device asks the user in the panel unless a grant covers it.

const { str, num } = harness.util;

const RESULT = {
  type: "object",
  properties: {
    device: { type: "string", description: "The device id from Devices." },
  },
  required: ["device"],
};

const ANSWER = (r: { ok: boolean; code: number; out: string; err: string; why: string }): string => {
  if (r.why.length > 0) return r.why;
  const body = r.err.length > 0 ? r.err : r.out;
  return "exit " + String(r.code) + (body.length > 0 ? "\n" + body : "");
};

harness.plugin({
  id: "devices",
  activate(api) {
    api.tools.add({
      name: "Devices",
      category: "device",
      description:
        "List the machines and phones lightcode can use: this machine, SSH machines and paired peers, VMs on a host, and Android phones, with whether each is online and what it last reported. The ids it answers are what the other device tools take.",
      input: { type: "object", properties: {} },
      call: async () => {
        const devices = await api.devices.list();
        const lines: string[] = [];
        for (const d of devices) {
          lines.push(
            d.id +
              " (" +
              d.kind +
              (d.via.length > 0 ? ", via " + d.via : "") +
              ")" +
              (d.name.length > 0 && d.name !== d.id ? " " + d.name : "") +
              (d.role.length > 0 ? ", " + d.role : "") +
              ": " +
              (d.online ? "online" : "offline") +
              (d.state.length > 0 ? ", " + d.state : "") +
              (d.model.length > 0 ? ", " + d.model : "") +
              (d.os.length > 0 ? ", " + d.os : "") +
              (d.trusted ? ", trusted" : ""),
          );
        }
        return lines.length > 0 ? lines.join("\n") : "No devices.";
      },
    });

    api.tools.add({
      name: "DeviceRun",
      category: "device",
      description:
        "Run a shell line on a device from Devices, in its folder cwd when given, and answer its output and exit code. Each call asks the user unless a grant covers the device. A phone in fastboot mode only takes fastboot commands through this tool, with `fastboot` as the start of the command, on the machine it is attached to: use the id local when it is attached to this machine, or the id of its via device when it is attached there.",
      input: {
        type: "object",
        properties: {
          device: { type: "string", description: "The device id from Devices." },
          command: { type: "string", description: "The shell line to run." },
          cwd: { type: "string", description: "The folder to run it in on the device. Optional." },
          timeoutMs: { type: "number", description: "Kill it after this many milliseconds. 60000 by default." },
        },
        required: ["device", "command"],
      },
      call: async (args) => {
        const device = str(args.device).trim();
        const command = str(args.command);
        if (device.length === 0) return "It needs a device id; Devices lists them.";
        if (command.trim().length === 0) return "It needs a command.";
        const cwd = str(args.cwd);
        const timeoutMs = num(args.timeoutMs, 60000);
        return ANSWER(await api.devices.run(device, command, cwd, timeoutMs));
      },
    });

    api.tools.add({
      name: "DevicePush",
      category: "device",
      description:
        "Copy a local file or folder to a device from Devices (scp for SSH, adb push for Android), and answer its output and exit code. Each call asks the user unless a grant covers the device.",
      input: {
        type: "object",
        properties: {
          device: { type: "string", description: "The device id from Devices." },
          from: { type: "string", description: "The local path." },
          to: { type: "string", description: "The path on the device." },
        },
        required: ["device", "from", "to"],
      },
      call: async (args) => {
        const device = str(args.device).trim();
        if (device.length === 0) return "It needs a device id; Devices lists them.";
        return ANSWER(await api.devices.push(device, str(args.from), str(args.to)));
      },
    });

    api.tools.add({
      name: "DevicePull",
      category: "device",
      description:
        "Copy a file or folder from a device from Devices back here (scp for SSH, adb pull for Android), and answer its output and exit code. Each call asks the user unless a grant covers the device.",
      input: {
        type: "object",
        properties: {
          device: { type: "string", description: "The device id from Devices." },
          from: { type: "string", description: "The path on the device." },
          to: { type: "string", description: "The local path." },
        },
        required: ["device", "from", "to"],
      },
      call: async (args) => {
        const device = str(args.device).trim();
        if (device.length === 0) return "It needs a device id; Devices lists them.";
        return ANSWER(await api.devices.pull(device, str(args.from), str(args.to)));
      },
    });

    api.tools.add({
      name: "DeviceSync",
      category: "device",
      description:
        "Copy the session's project to an SSH or vm device with rsync, and answer the folder it is in there (`~/lightcode-devices/<project name>`): DeviceRun in that folder can build and run it. Each call asks the user unless a grant covers the device.",
      input: RESULT,
      call: async (args) => {
        const device = str(args.device).trim();
        if (device.length === 0) return "It needs a device id; Devices lists them.";
        return ANSWER(await api.devices.sync(device));
      },
    });
  },
});

export {};
