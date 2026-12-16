// How the client reaches a VM (REMOTE.md, "Virtual machines on a host"): ssh to the agent user at
// 127.0.0.1 on the VM's host, through the host as a jump when it is remote. One builder for the
// mode's own login and for the registry's devices, which run, copy and sync over it.
import { chmodSync, lstatSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { log } from "@lightstart/lib/log.ts";
import { VmHost } from "./host.ts";
import { VmInfo, VmManager } from "./vms.ts";
import { identity } from "../../identity.ts";

export const isRemote = (host: string): boolean => host.length > 0 && host !== "local";

const hostFor = (target: string): VmHost => (isRemote(target) ? VmHost.ssh(target) : VmHost.local());

/** The engine over `target`; a remote host is also the jump the client reaches its VMs through. */
export const makeManager = (
  target: string,
  home: string,
  host: (target: string) => VmHost = hostFor,
): VmManager => {
  const remote = isRemote(target);
  const manager = new VmManager(host(remote ? target : ""), home);
  manager.jump = remote ? target : "";
  return manager;
};

/** Where a VM answers on its host: its key, its known_hosts file, its forwarded port and its jump. */
export class VmSshTarget {
  key = "";
  knownHosts = "";
  port = 0;
  jump = "";
  /** The control socket that shares one connection (REMOTE.md, "What crosses a link"); "" for none. */
  controlPath = "";
}

/** A Unix socket path is limited to about 104 bytes; stay under 100. */
const SOCKET_MAX = 100;

/**
 * The short folder a socket takes when the store's own path is too long: this user's, mode 0700,
 * a real folder and not a symlink. "" when it cannot be used, with the reason in the log.
 */
const shortSocketDir = (): string => {
  const uid = process.getuid !== undefined ? process.getuid() : -1;
  const dir = "/tmp/" + identity.name + "-ssh-" + String(uid);
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = lstatSync(dir);
    if (st.isSymbolicLink()) {
      log("ssh: refusing the socket folder " + dir + ": it is a symbolic link");
      return "";
    }
    if (!st.isDirectory()) {
      log("ssh: refusing the socket folder " + dir + ": it is not a folder");
      return "";
    }
    if (uid >= 0 && st.uid !== uid) {
      log("ssh: refusing the socket folder " + dir + ": it is not owned by this user");
      return "";
    }
    chmodSync(dir, 0o700);
    return dir;
  } catch (err) {
    log("ssh: refusing the socket folder " + dir + ": " + (err instanceof Error ? err.message : String(err)));
    return "";
  }
};

/** One connection's control socket under the store's ssh folder; a long id is hashed, and a store too long for that falls back to a short folder. */
export const controlPathFor = (id: string, root: string): string => {
  const dir = join(root, "ssh");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const name = id.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 40);
  const direct = join(dir, name.length > 0 ? name : "device");
  if (direct.length <= SOCKET_MAX) return direct;
  const hash = createHash("sha256").update(id).digest("hex").slice(0, 16);
  const stored = join(dir, hash);
  if (stored.length <= SOCKET_MAX) return stored;
  const short = shortSocketDir();
  return short.length > 0 ? join(short, hash) : "";
};

/** The options that share one connection per device: ControlMaster auto, its socket, ControlPersist. */
export const controlOptions = (path: string): string[] => {
  if (path.length === 0) return [];
  return ["-o", "ControlMaster=auto", "-o", "ControlPath=" + path, "-o", "ControlPersist=600"];
};

/** An ssh destination and the options to reach it, as deviceSpawnArgv and controlExit run them. */
export class SshLink {
  kind = "";
  options: string[] = [];
  destination = "";
}

/** A reverse forward: a remote port (0 lets ssh choose) to a local host and port. */
export class Forward {
  remotePort = 0;
  localHost = "127.0.0.1";
  localPort = 0;
}

const shellQuote = (s: string): string => "'" + s.replace(/'/g, "'\\''") + "'";

const remoteQuote = (command: string[]): string => command.map((a: string) => shellQuote(a)).join(" ");

/**
 * The argv to run one long-lived command on `link` for a client-held process (an agent, a relay):
 * no pty (`-T`, so stdout stays clean for stream-json and ACP), the shared connection, and each
 * reverse forward. The ssh client stays in the foreground until the command ends.
 */
export const deviceSpawnArgv = (link: SshLink, remoteCommand: string[], forwards: Forward[]): string[] => {
  const args: string[] = ["ssh", "-T"];
  // A forward set up through a shared connection is made by its master, which alone prints the port
  // ssh picked for -R 0: a process with forwards gets a connection of its own, so its ssh says it.
  const own = forwards.length > 0;
  for (let i = 0; i < link.options.length; i++) {
    const option = link.options[i];
    const next = i + 1 < link.options.length ? link.options[i + 1] : "";
    if (own && option === "-o" && /^Control(Master|Path|Persist)=/.test(next)) {
      i++;
      continue;
    }
    args.push(option);
  }
  if (own) args.push("-o", "ControlMaster=no", "-o", "ControlPath=none");
  args.push("-o", "ExitOnForwardFailure=yes");
  for (const f of forwards) args.push("-R", String(f.remotePort) + ":" + f.localHost + ":" + String(f.localPort));
  args.push(link.destination);
  if (remoteCommand.length > 0) args.push(remoteQuote(remoteCommand));
  return args;
};

/** The argv that closes a published `link`'s shared connection. */
export const controlExit = (link: SshLink): string[] => {
  const args: string[] = ["ssh", "-O", "exit"];
  for (const option of link.options) args.push(option);
  args.push(link.destination);
  return args;
};

/** Whether a shared connection is up: `ssh -O check`. */
export const controlCheck = (link: SshLink): string[] => {
  const args: string[] = ["ssh", "-O", "check"];
  for (const option of link.options) args.push(option);
  args.push(link.destination);
  return args;
};

/** The `-L` spec of a forward that listens on this machine's loopback and reaches the device's loopback only. */
export const forwardSpec = (remotePort: number, localPort: number): string =>
  "127.0.0.1:" + String(localPort) + ":127.0.0.1:" + String(remotePort);

/** The argv that adds a forward to a shared connection already up: `ssh -O forward -L ...`. */
export const forwardAddArgv = (link: SshLink, spec: string): string[] => {
  const args: string[] = ["ssh", "-O", "forward", "-L", spec];
  for (const option of link.options) args.push(option);
  args.push(link.destination);
  return args;
};

/** The argv that opens a forward and, with controlOptions, makes the shared connection: `ssh -N -L ...`. */
export const forwardStartArgv = (link: SshLink, spec: string): string[] => {
  const args: string[] = ["ssh", "-N"];
  for (const option of link.options) args.push(option);
  args.push("-L", spec, link.destination);
  return args;
};

/** The argv that closes a forward: `ssh -O cancel -L ...`. */
export const forwardCancelArgv = (link: SshLink, spec: string): string[] => {
  const args: string[] = ["ssh", "-O", "cancel", "-L", spec];
  for (const option of link.options) args.push(option);
  args.push(link.destination);
  return args;
};

/** The port ssh printed after `-R 0:...`, 0 when the line is not one (or names no port). */
export const parseAllocatedPort = (line: string): number => {
  const m = /Allocated port (\d+) for remote forward/.exec(line);
  return m !== null ? Number(m[1]) : 0;
};

/** The ssh options for a VM, without the target. */
export const sshOptions = (t: VmSshTarget): string[] => {
  const args: string[] = [
    "-o", "BatchMode=yes",
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", "UserKnownHostsFile=" + t.knownHosts,
    "-o", "ForwardAgent=no",
    "-o", "ForwardX11=no",
    "-i", t.key,
    "-p", String(t.port),
  ];
  if (t.jump.length > 0) args.push("-J", t.jump);
  for (const option of controlOptions(t.controlPath)) args.push(option);
  return args;
};

/** The ssh options a command runs with, the target last. */
export const sshArgsFor = (t: VmSshTarget): string[] => sshOptions(t).concat("agent@127.0.0.1");

/** The same options for scp, whose port flag is -P. */
export const scpOptions = (t: VmSshTarget): string[] => {
  const args = sshOptions(t);
  for (let i = 0; i < args.length; i++) if (args[i] === "-p") args[i] = "-P";
  return args;
};

/** The ssh command rsync's `-e` runs, options and all. */
export const sshCommand = (t: VmSshTarget): string => ["ssh"].concat(sshOptions(t)).join(" ");

/** The ssh argv for a VM of `manager`, its key and its port. */
export const sshArgs = (manager: VmManager, info: VmInfo, key: string): string[] => {
  const t = new VmSshTarget();
  t.key = key;
  t.knownHosts = manager.knownHostsFor(info.name);
  t.port = info.port;
  t.jump = manager.jump;
  return sshArgsFor(t);
};
