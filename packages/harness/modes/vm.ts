// --vm: make and run Linux VMs with QEMU on this machine or on one reached over SSH (REMOTE.md,
// "Virtual machines on a host"). Its commands speak to the engine in the services' vm/ through a
// VmHost: a list, create, up, down, status, destroy and ssh. No terminal, no folder.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { errorMessage } from "@lightstart/lib/json.ts";
import { identity } from "../identity.ts";
import { shellQuote, VmSpec } from "../services/vm/plan.ts";
import { isRemote, makeManager, sshArgs } from "../services/vm/ssh.ts";
import { VmInfo, VmManager } from "../services/vm/vms.ts";
import { DeviceInfo, Devices } from "../services/devices.ts";
import { Store } from "../services/store.ts";

export { makeManager };

const SSH_TIMEOUT_MS = 5 * 60 * 1000;
const PROGRESS_MS = 5000;

const USAGE = [
  "usage: " + identity.name + " --vm <command> [name] [options]",
  "",
  "commands:",
  "  list",
  "  create <name> [--memory MB] [--cpus N] [--disk GB] [--image <path>]",
  "  add <name>",
  "  up <name>",
  "  down <name>",
  "  status <name>",
  "  destroy <name>",
  "  ssh <name> [-- command...]",
  "",
  "options:",
  "  --host <target>  the VM host: local (the default) or an SSH target, user@host",
].join("\n");

/** The parsed command line. */
export class VmArgs {
  command = "";
  name = "";
  host = "";
  memory = 4096;
  cpus = 4;
  diskGb = 40;
  image = "";
  /** The words after `--`, run by `ssh`. */
  remote: string[] = [];
}

const positive = (value: string, flag: string): number => {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(flag + " needs a positive whole number, not " + value);
  return n;
};

const valueAfter = (argv: readonly string[], at: number, flag: string): string => {
  const value = argv[at + 1];
  if (value === undefined) throw new Error(flag + " needs a value");
  return value;
};

/** `--vm`'s words as a command; a bad one throws with what to fix. */
export const parseVmArgs = (argv: readonly string[]): VmArgs => {
  const parsed = new VmArgs();
  const positional: string[] = [];
  let afterDash = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--vm") continue;
    if (afterDash) {
      parsed.remote.push(a);
      continue;
    }
    if (a === "--") {
      afterDash = true;
      continue;
    }
    if (a === "--host") {
      parsed.host = valueAfter(argv, i, "--host");
      i++;
      continue;
    }
    if (a === "--memory") {
      parsed.memory = positive(valueAfter(argv, i, "--memory"), "--memory");
      i++;
      continue;
    }
    if (a === "--cpus") {
      parsed.cpus = positive(valueAfter(argv, i, "--cpus"), "--cpus");
      i++;
      continue;
    }
    if (a === "--disk") {
      parsed.diskGb = positive(valueAfter(argv, i, "--disk"), "--disk");
      i++;
      continue;
    }
    if (a === "--image") {
      parsed.image = valueAfter(argv, i, "--image");
      i++;
      continue;
    }
    if (a.startsWith("--")) throw new Error("unknown option: " + a);
    positional.push(a);
  }

  parsed.command = positional.length > 0 ? positional[0] : "";
  parsed.name = positional.length > 1 ? positional[1] : "";
  if (positional.length > 2) throw new Error("unexpected argument: " + positional[2]);
  if (parsed.command === "list") {
    if (parsed.name.length > 0) throw new Error("list takes no name");
    if (parsed.remote.length > 0) throw new Error("list takes no command");
    return parsed;
  }
  if (!["create", "add", "up", "down", "status", "destroy", "ssh"].includes(parsed.command)) {
    throw new Error(parsed.command.length > 0 ? "unknown command: " + parsed.command : "a command is needed");
  }
  if (parsed.name.length === 0) throw new Error(parsed.command + " needs a name");
  if (parsed.remote.length > 0 && parsed.command !== "ssh") throw new Error("only ssh takes a command after --");
  return parsed;
};

/** What the mode writes and how it reaches the host, the clock and ssh; a test replaces them. */
export interface VmRunner {
  out(line: string): void;
  err(line: string): void;
  /** The manager over `target`: local for "" or "local", else over SSH with the VM reached as a jump. */
  manager(target: string): VmManager;
  /** Run ssh with the process's own stdio; settles with its exit code. */
  ssh(args: string[]): Promise<number>;
  now(): number;
  /** The registry `create`, `add` and `destroy` keep the VM in; a test passes a temp one. */
  devices?: Devices;
}

const friendly = (message: string): string => {
  if (message.includes("no QEMU system binary")) {
    return "no QEMU on the host: install it with your package manager (qemu-system-x86 or qemu-system-arm on Debian and Ubuntu, qemu with Homebrew on macOS)";
  }
  if (message.includes("no qemu-img")) {
    return "no qemu-img beside QEMU on the host: install the QEMU package, which includes it";
  }
  if (message.includes("no ISO tool")) {
    return "no ISO tool on the host: install genisoimage or xorriso (sudo apt install genisoimage), or use a Mac with hdiutil";
  }
  return message;
};

const trimRight = (text: string): string => {
  let end = text.length;
  while (end > 0 && text.charAt(end - 1) === " ") end--;
  return text.slice(0, end);
};

const pad = (text: string, width: number): string => {
  let out = text;
  while (out.length < width) out = out + " ";
  return out;
};

const printTable = (out: (line: string) => void, headers: string[], rows: string[][]): void => {
  const widths: number[] = [];
  for (let i = 0; i < headers.length; i++) widths.push(headers[i].length);
  for (const row of rows)
    for (let i = 0; i < row.length; i++) if (row[i].length > widths[i]) widths[i] = row[i].length;
  const lineOf = (cells: string[]): string => {
    const parts: string[] = [];
    for (let i = 0; i < cells.length; i++) parts.push(pad(cells[i], widths[i]));
    return trimRight(parts.join("  "));
  };
  out(lineOf(headers));
  for (const row of rows) out(lineOf(row));
};

const listVms = async (manager: VmManager, runner: VmRunner): Promise<number> => {
  const infos = await manager.list();
  if (infos.length === 0) {
    runner.out("no VMs on this host");
    return 0;
  }
  const rows: string[][] = [];
  for (const info of infos) {
    rows.push([
      info.name,
      info.running ? "running" : "stopped",
      info.arch,
      String(info.port),
      String(info.memory) + " MB",
      String(info.cpus),
    ]);
  }
  printTable(runner.out, ["NAME", "STATE", "ARCH", "PORT", "MEMORY", "CPUS"], rows);
  return 0;
};

const loginLine = (manager: VmManager, info: VmInfo, key: string): string => {
  let line = "ssh -i " + shellQuote(key) + " -p " + String(info.port);
  if (manager.jump.length > 0) line += " -J " + shellQuote(manager.jump);
  return line + " agent@127.0.0.1";
};

const found = async (manager: VmManager, name: string): Promise<VmInfo> => {
  const info = await manager.status(name);
  if (info === null) throw new Error("no VM named " + name);
  return info;
};

/** The host part of an SSH target (`user@host` gives `host`), for the registry id. */
const hostPart = (target: string): string => target.slice(target.lastIndexOf("@") + 1);

/** The registry device a VM on `host` is: its name, the host as `via`, and its port. */
const vmDevice = (name: string, host: string, port: number): DeviceInfo => {
  const remote = isRemote(host);
  const d = new DeviceInfo();
  d.id = remote ? "vm-" + name + "@" + hostPart(host) : "vm-" + name;
  d.name = name;
  d.kind = "vm";
  d.address = name;
  d.via = remote ? host : "";
  d.port = port;
  return d;
};

const register = (runner: VmRunner, d: DeviceInfo): void => {
  if (runner.devices !== undefined) runner.devices.add(d);
};

const unregister = (runner: VmRunner, name: string, host: string): void => {
  if (runner.devices !== undefined) runner.devices.remove(vmDevice(name, host, 0).id);
};

const addExisting = async (parsed: VmArgs, manager: VmManager, runner: VmRunner): Promise<number> => {
  const info = await found(manager, parsed.name);
  const d = vmDevice(parsed.name, parsed.host, info.port);
  register(runner, d);
  runner.out("added " + d.id + " (port " + String(info.port) + ")");
  return 0;
};

const create = async (parsed: VmArgs, manager: VmManager, runner: VmRunner): Promise<number> => {
  if (parsed.image.length > 0) {
    if (isRemote(parsed.host)) {
      throw new Error("--image needs a local host: " + parsed.image + " is on this machine, and a remote host only downloads its own image");
    }
    if (!existsSync(parsed.image)) throw new Error("no file at " + parsed.image);
  }

  const facts = await manager.probe();
  if (facts.qemuSystem.length === 0) throw new Error("the host has no QEMU system binary for " + facts.arch);
  if (facts.qemuImg.length === 0) throw new Error("the host has no qemu-img beside QEMU");
  if (facts.isoTool.length === 0) throw new Error("the host has no ISO tool");
  if (!facts.isMac && facts.accel !== "kvm") runner.err(identity.name + " vm: no KVM on the host, so the VM runs slowly");

  const key = manager.keyPath(parsed.name);
  const spec = new VmSpec();
  spec.name = parsed.name;
  spec.memory = parsed.memory;
  spec.cpus = parsed.cpus;
  spec.diskGb = parsed.diskGb;
  spec.imageSource = parsed.image;
  spec.publicKey = manager.ensureKey(parsed.name);

  if (parsed.image.length > 0) runner.out("using " + parsed.image + " for the image cache");
  const info = await manager.create(spec);
  register(runner, vmDevice(info.name, parsed.host, info.port));
  runner.out("made " + info.name + " (" + info.arch + ", port " + String(info.port) + ")");
  await manager.up(info.name);

  runner.out("waiting for SSH (up to 5 minutes)");
  let last = runner.now();
  const up = await manager.waitSsh(info.name, key, SSH_TIMEOUT_MS, () => {
    const now = runner.now();
    if (now - last >= PROGRESS_MS) {
      runner.out(".");
      last = now;
    }
  });
  if (!up) {
    throw new Error("SSH did not answer in 5 minutes: check `" + identity.name + " --vm status " + info.name + "` and the console log under ~/" + identity.storeFolder + "/vms/" + info.name + "/ on the host");
  }
  runner.out("SSH is up");
  runner.out("log in with: " + loginLine(manager, info, key));
  return 0;
};

const dispatch = async (parsed: VmArgs, runner: VmRunner): Promise<number> => {
  const manager = runner.manager(parsed.host);
  if (parsed.command === "list") return listVms(manager, runner);
  if (parsed.command === "create") return create(parsed, manager, runner);
  if (parsed.command === "add") return addExisting(parsed, manager, runner);
  if (parsed.command === "up") {
    const before = await found(manager, parsed.name);
    const info = await manager.up(parsed.name);
    runner.out(before.running ? info.name + " is already running" : "started " + info.name);
    return 0;
  }
  if (parsed.command === "down") {
    await found(manager, parsed.name);
    const wasRunning = await manager.down(parsed.name);
    runner.out(wasRunning ? "stopped " + parsed.name : parsed.name + " was not running");
    return 0;
  }
  if (parsed.command === "status") {
    const info = await found(manager, parsed.name);
    runner.out(info.name + ": " + (info.running ? "running" : "stopped") + ", " + info.arch + ", port " + String(info.port) + ", " + String(info.memory) + " MB, " + String(info.cpus) + " cpus");
    return 0;
  }
  if (parsed.command === "destroy") {
    await found(manager, parsed.name);
    const dir = await manager.destroy(parsed.name);
    unregister(runner, parsed.name, parsed.host);
    runner.out("removed " + parsed.name + ": " + dir);
    runner.out("the image cache is kept");
    return 0;
  }

  const info = await found(manager, parsed.name);
  const key = manager.keyPath(parsed.name);
  if (!existsSync(key)) throw new Error("no key for " + parsed.name + ": run `" + identity.name + " --vm create " + parsed.name + "` first");
  const args = sshArgs(manager, info, key);
  for (const word of parsed.remote) args.push(word);
  return runner.ssh(args);
};

/** `--vm`'s run: the process's words, the engine and where its lines go. */
export const runVm = async (argv: readonly string[], runner: VmRunner): Promise<number> => {
  let parsed: VmArgs;
  try {
    parsed = parseVmArgs(argv);
  } catch (e) {
    runner.err(identity.name + " vm: " + errorMessage(e, "bad arguments"));
    runner.err(USAGE);
    return 2;
  }
  try {
    return await dispatch(parsed, runner);
  } catch (e) {
    runner.err(identity.name + " vm: " + friendly(errorMessage(e, "failed")));
    return 1;
  }
};

export const matches = (argv: readonly string[]): boolean => argv.includes("--vm");

const runSsh = (args: string[]): Promise<number> =>
  new Promise<number>((resolve) => {
    const child = spawn("ssh", args, { stdio: "inherit" });
    child.on("error", () => resolve(127));
    child.on("close", (code: number | null) => resolve(code === null ? 1 : code));
  });

export const main = async (argv: readonly string[]): Promise<number> => {
  const home = homedir();
  const runner: VmRunner = {
    out: (line: string): void => {
      console.log(line);
    },
    err: (line: string): void => {
      console.error(line);
    },
    manager: (target: string): VmManager => makeManager(target, home),
    ssh: runSsh,
    now: (): number => Date.now(),
    devices: new Devices(Store.defaultRoot()),
  };
  return runVm(argv, runner);
};
