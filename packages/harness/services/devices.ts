// The devices lightcode can use (DEVICES.md): the registry in the store's devices.json and the
// grants the user gave, discovery of this machine, SSH hosts and paired peers, Android phones over
// adb, the status each reported when last reached, and the calls that act on one (a shell line,
// copying files, scanning for phones, copying the session's project with rsync). Every command is
// bounded; a status is kept 30 s.
import { spawnCapped, SpawnOptions } from "@lightstart/lib/process.ts";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { errorMessage, parseJson, recordOf, str, num, listOf } from "@lightstart/lib/json.ts";
import { readTextOr, writeAtomic } from "@lightstart/lib/fs.ts";
import { AddressLookup } from "./address-lookup.ts";
import { PairedPeers } from "./paired-peers.ts";
import {
  controlCheck,
  controlExit as controlExitFor,
  controlOptions,
  controlPathFor,
  deviceSpawnArgv as spawnArgvFor,
  Forward,
  forwardAddArgv,
  forwardCancelArgv,
  forwardSpec,
  forwardStartArgv,
  SshLink,
  makeManager,
  scpOptions,
  sshArgsFor,
  sshOptions,
  sshCommand,
  VmSshTarget,
} from "./vm/ssh.ts";
import { VmManager } from "./vm/vms.ts";

export class DeviceInfo {
  id = "";
  name = "";
  kind = "local";
  address = "";
  /** The peer's mDNS host name (`<name>.local`), "" when its address is all lightcode knows. */
  host = "";
  via = "";
  /** A `vm` device's forwarded SSH port on its host; 0 for the other kinds. */
  port = 0;
  role = "";
  online = false;
  model = "";
  os = "";
  state = "";
  lastSeenMs = 0;
  trusted = false;

  toJson(): unknown {
    const v: unknown = {
      id: this.id,
      name: this.name,
      kind: this.kind,
      address: this.address,
      host: this.host,
      via: this.via,
      port: this.port,
      role: this.role,
      online: this.online,
      model: this.model,
      os: this.os,
      state: this.state,
      lastSeenMs: this.lastSeenMs,
      trusted: this.trusted,
    };
    return v;
  }
}

export class DeviceGrant {
  device = "";
  scope = "";
  project = "";
  until = 0;

  static parse(v: unknown): DeviceGrant | null {
    const r = recordOf(v);
    if (r === null) return null;
    const g = new DeviceGrant();
    g.device = str(r["device"]);
    g.scope = str(r["scope"]);
    g.project = str(r["project"]);
    g.until = num(r["until"], 0);
    return g.device.length > 0 ? g : null;
  }

  toJson(): unknown {
    const v: unknown = { device: this.device, scope: this.scope, project: this.project, until: this.until };
    return v;
  }
}

export class DeviceResult {
  ok = false;
  code = -1;
  out = "";
  err = "";
  why = "";

  toJson(): unknown {
    const v: unknown = { ok: this.ok, code: this.code, out: this.out, err: this.err, why: this.why };
    return v;
  }
}

/** One open port forward (REMOTE.md, "Previews"): a loopback port here to one on the device. */
export class DeviceForward {
  device = "";
  remote = 0;
  local = 0;
  since = 0;
  /** The `-L` spec the ssh connection carries: 127.0.0.1:local:127.0.0.1:remote. */
  spec = "";

  toJson(): unknown {
    const v: unknown = { device: this.device, remote: this.remote, local: this.local, since: this.since };
    return v;
  }
}

class RegistryFile {
  devices: DeviceInfo[] = [];
  grants: DeviceGrant[] = [];
}

const isPort = (n: number): boolean => Number.isInteger(n) && n > 0 && n <= 65535;

/** A free loopback port, asked of this machine. */
const freeLocalPort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", (e: Error) => reject(e));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      server.close(() => (port > 0 ? resolve(port) : reject(new Error("could not choose a local port"))));
    });
  });

type Cache = { atMs: number; info: DeviceInfo };

const CACHE_MS = 30000;
const OUTPUT_MAX = 20000;
const STATUS_MAX = 200;

const q = (s: string): string => "'" + s.replace(/'/g, "'\\''") + "'";

const cut = (text: string): string => (text.length > OUTPUT_MAX ? text.slice(0, OUTPUT_MAX) + "\n[output cut]" : text);

const run = async (command: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number; out: string; err: string; timedOut: boolean }> => {
  const o = new SpawnOptions();
  o.timeoutMs = timeoutMs;
  o.maxBytes = 256 * 1024;
  if (cwd.length > 0) o.cwd = cwd;
  const r = await spawnCapped(command, args, o);
  return { code: r.timedOut ? -1 : r.error.length > 0 ? -1 : r.code, out: r.text, err: r.error.length > 0 ? r.error : r.err, timedOut: r.timedOut };
};

/**
 * A command that failed because it could not reach the machine: ssh's exit 255 (scp and rsync pass it on)
 * with one of its connect messages. A command that ran out of its own time is not one, so it never runs twice.
 */
const connectFailure = (a: { code: number; out: string; err: string; timedOut: boolean }): boolean => {
  if (a.code !== 255 || a.timedOut) return false;
  return /no route to host|connection refused|connection timed out|could not resolve hostname|operation timed out/i.test(a.err + "\n" + a.out);
};

/** The `Host` names of ~/.ssh/config, wildcards and negations left out. */
const sshHosts = (home: string): string[] => {
  const file = join(home, ".ssh", "config");
  if (!existsSync(file)) return [];
  const out: string[] = [];
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2 || parts[0].toLowerCase() !== "host") continue;
    for (let i = 1; i < parts.length; i++) {
      const name = parts[i];
      if (name.includes("*") || name.includes("?") || name.startsWith("!") || out.includes(name)) continue;
      out.push(name);
    }
  }
  return out;
};

/** The serials `adb devices -l` lists, with their state. */
const adbDevices = async (via: string): Promise<{ serial: string; state: string; model: string }[]> => {
  let code = 0;
  let text = "";
  if (via.length === 0) {
    const r = await run("adb", ["devices", "-l"], "", 5000);
    code = r.code;
    text = r.out;
  } else {
    const r = await run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", via, "adb devices -l"], "", 8000);
    code = r.code;
    text = r.out;
  }
  const out: { serial: string; state: string; model: string }[] = [];
  if (code !== 0) return out;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith("List of devices") || line.startsWith("*")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    let model = "";
    for (const p of parts) if (p.startsWith("model:")) model = p.slice(6);
    out.push({ serial: parts[0], state: parts[1], model: model });
  }
  return out;
};

/** The ip:port addresses `adb mdns services` lists. */
const adbMdns = async (): Promise<string[]> => {
  const r = await run("adb", ["mdns", "services"], "", 5000);
  const out: string[] = [];
  if (r.code !== 0) return out;
  for (const raw of r.out.split("\n")) {
    const m = raw.match(/(\d{1,3}(?:\.\d{1,3}){3}:\d+)/);
    if (m !== null && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
};

/** The serials `fastboot devices` lists, over `via`'s SSH when given. */
const fastbootSerials = async (via: string = ""): Promise<string[]> => {
  const r = via.length === 0 ? await run("fastboot", ["devices"], "", 5000) : await run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=5", via, "fastboot devices"], "", 8000);
  const out: string[] = [];
  if (r.code !== 0) return out;
  for (const raw of r.out.split("\n")) {
    const line = raw.trim();
    if (line.length === 0) continue;
    out.push(line.split(/\s+/)[0]);
  }
  return out;
};

/** Runs a command for a `vm` device; a test subclasses it. */
export class VmCommand {
  run(command: string, args: string[], timeoutMs: number): Promise<{ code: number; out: string; err: string; timedOut: boolean }> {
    return run(command, args, "", timeoutMs);
  }
}

export class Devices {
  readonly root: string;
  /** The LAN lookup a failed SSH connect to a peer uses; a test replaces it. */
  lookup: AddressLookup;
  /** Grants the user gave for this session only, kept in memory (DEVICES.md). */
  private readonly sessionGrants = new Set<string>();
  private readonly status = new Map<string, Cache>();
  private discoveredAt = 0;
  private discovered: DeviceInfo[] = [];
  /** The manager a test uses for every `vm` device, instead of building one from its host. */
  vmManager: VmManager | null = null;
  /** Runs a `vm` device's ssh, scp or rsync; a test replaces it. */
  vmCommand: VmCommand = new VmCommand();
  /** The forwards open now (REMOTE.md, "Previews"). */
  private readonly openForwards: DeviceForward[] = [];
  /** The ssh processes that made a forward's shared connection, closed on quit. */
  private readonly forwardMasters = new Map<string, ChildProcess>();

  constructor(root: string, lookup: AddressLookup = new AddressLookup()) {
    this.root = root;
    this.lookup = lookup;
    process.on("exit", () => this.closeForwardsNow());
  }

  get file(): string {
    return join(this.root, "devices.json");
  }

  private load(): RegistryFile {
    const reg = new RegistryFile();
    const text = readTextOr(this.file, "");
    if (text.length === 0) return reg;
    const r = recordOf(parseJson(text));
    if (r === null) return reg;
    for (const v of listOf(r["devices"])) {
      const d = this.recordOf(v);
      if (d !== null) reg.devices.push(d);
    }
    for (const v of listOf(r["grants"])) {
      const g = DeviceGrant.parse(v);
      if (g !== null) reg.grants.push(g);
    }
    return reg;
  }

  private recordOf(v: unknown): DeviceInfo | null {
    const r = recordOf(v);
    if (r === null) return null;
    const d = new DeviceInfo();
    d.id = str(r["id"]);
    d.name = str(r["name"]);
    d.kind = str(r["kind"]);
    d.address = str(r["address"]);
    d.host = str(r["host"]);
    d.via = str(r["via"]);
    d.port = num(r["port"], 0);
    d.role = str(r["role"]);
    d.trusted = r["trusted"] === true;
    return d.id.length > 0 ? d : null;
  }

  private save(reg: RegistryFile): void {
    const devices: unknown[] = [];
    for (const d of reg.devices) devices.push(d.toJson());
    const grants: unknown[] = [];
    for (const g of reg.grants) grants.push(g.toJson());
    const v: unknown = { devices: devices, grants: grants };
    writeAtomic(this.file, JSON.stringify(v, null, 2) + "\n");
  }

  /** Give this session a grant for `device` (not written). */
  allowForSession(device: string): void {
    this.sessionGrants.add(device);
  }

  /** Write a project grant, or make the device trusted, into devices.json. */
  grant(device: string, scope: string, project: string): void {
    const reg = this.load();
    if (scope === "always") {
      for (const d of reg.devices) if (d.id === device) d.trusted = true;
      reg.grants = reg.grants.filter((g: DeviceGrant) => !(g.device === device && g.scope === "always"));
      const g = new DeviceGrant();
      g.device = device;
      g.scope = "always";
      g.project = "";
      reg.grants.push(g);
    } else if (scope === "project") {
      reg.grants = reg.grants.filter((g: DeviceGrant) => !(g.device === device && g.scope === "project" && g.project === project));
      const g = new DeviceGrant();
      g.device = device;
      g.scope = "project";
      g.project = project;
      reg.grants.push(g);
    }
    this.save(reg);
  }

  /** The grant covering `device` for `project`: "always", "project", "session" or "". */
  grantFor(device: string, project: string): string {
    const reg = this.load();
    for (const d of reg.devices) if (d.id === device && d.trusted) return "always";
    for (const g of reg.grants) if (g.device === device && g.scope === "always") return "always";
    for (const g of reg.grants) if (g.device === device && g.scope === "project" && (g.project === project || g.project.length === 0)) return "project";
    if (this.sessionGrants.has(device)) return "session";
    return "";
  }

  /** The device with id `id` as the registry and discovery have it, or null. */
  find(id: string): DeviceInfo | null {
    const reg = this.load();
    for (const d of reg.devices) if (d.id === id) return d;
    for (const d of this.candidates(reg)) if (d.id === id) return d;
    return null;
  }

  private candidates(reg: RegistryFile): DeviceInfo[] {
    const out: DeviceInfo[] = [];
    const seen = new Set<string>();
    for (const d of reg.devices) {
      seen.add(d.id);
      out.push(d);
    }
    if (!seen.has("local")) {
      const local = new DeviceInfo();
      local.id = "local";
      local.name = "This machine";
      local.kind = "local";
      out.push(local);
    }
    const home = homedir();
    for (const host of sshHosts(home)) {
      if (seen.has(host)) continue;
      seen.add(host);
      const d = new DeviceInfo();
      d.id = host;
      d.name = host;
      d.kind = "ssh";
      d.address = host;
      out.push(d);
    }
    const peers = new PairedPeers(this.root);
    for (const p of peers.list()) {
      const id = "peer-" + p.id;
      if (seen.has(id)) continue;
      seen.add(id);
      const d = new DeviceInfo();
      d.id = id;
      d.name = p.name.length > 0 ? p.name : p.address;
      d.kind = "ssh";
      d.host = p.host;
      d.address = p.host.length > 0 ? p.host : p.address;
      out.push(d);
    }
    return out;
  }

  /** The devices, their status checked at most every 30 s. */
  async list(): Promise<DeviceInfo[]> {
    const reg = this.load();
    const cands = this.candidates(reg);
    if (Date.now() - this.discoveredAt > CACHE_MS) {
      this.discoveredAt = Date.now();
      const here = await adbDevices("");
      const mdns = await adbMdns();
      const fast = await fastbootSerials();
      const known = new Set<string>();
      for (const c of cands) if (c.kind === "android") known.add(c.address);
      const found: DeviceInfo[] = [];
      for (const a of here) {
        if (known.has(a.serial)) continue;
        known.add(a.serial);
        const d = new DeviceInfo();
        d.id = a.serial;
        d.name = a.model.length > 0 ? a.model : a.serial;
        d.kind = "android";
        d.address = a.serial;
        found.push(d);
      }
      for (const address of mdns) {
        if (known.has(address)) continue;
        known.add(address);
        const d = new DeviceInfo();
        d.id = address;
        d.name = address;
        d.kind = "android";
        d.address = address;
        found.push(d);
      }
      for (const serial of fast) {
        if (known.has(serial)) continue;
        known.add(serial);
        const d = new DeviceInfo();
        d.id = serial;
        d.name = serial;
        d.kind = "android";
        d.address = serial;
        d.state = "fastboot";
        found.push(d);
      }
      this.discovered = found;
    }
    const known = new Set<string>();
    for (const c of cands) known.add(c.id);
    for (const d of this.discovered) {
      if (known.has(d.id)) continue;
      known.add(d.id);
      cands.push(d);
    }
    const out: DeviceInfo[] = [];
    for (const d of cands) {
      const info = await this.statusOf(d);
      out.push(info);
    }
    return out;
  }

  /** The registry's devices as devices.json holds them, without status or discovery. */
  registered(): DeviceInfo[] {
    return this.load().devices;
  }

  /** Add `d` to devices.json when its id is not there already. */
  add(d: DeviceInfo): void {
    const reg = this.load();
    for (const old of reg.devices) if (old.id === d.id) return;
    const copy = this.clone(d);
    reg.devices.push(copy);
    this.save(reg);
  }

  /** Remove `id` and its grants from devices.json. */
  remove(id: string): void {
    const reg = this.load();
    reg.devices = reg.devices.filter((d: DeviceInfo) => d.id !== id);
    reg.grants = reg.grants.filter((g: DeviceGrant) => g.device !== id);
    this.save(reg);
  }

  /** Rename the registered device `id`. */
  rename(id: string, name: string): void {
    const reg = this.load();
    for (const d of reg.devices) if (d.id === id) d.name = name;
    this.save(reg);
  }

  /** Set the registered device `id`'s role. */
  setRole(id: string, role: string): void {
    const reg = this.load();
    for (const d of reg.devices) if (d.id === id) d.role = role;
    this.save(reg);
  }

  /** Mark the registered device `id` trusted or not (always allowed). */
  setTrusted(id: string, trusted: boolean): void {
    const reg = this.load();
    for (const d of reg.devices) if (d.id === id) d.trusted = trusted;
    const keep: DeviceGrant[] = [];
    for (const g of reg.grants) {
      if (g.device === id && g.scope === "always" && !trusted) continue;
      keep.push(g);
    }
    reg.grants = keep;
    if (trusted) {
      let has = false;
      for (const g of reg.grants) if (g.device === id && g.scope === "always") has = true;
      if (!has) {
        const g = new DeviceGrant();
        g.device = id;
        g.scope = "always";
        reg.grants.push(g);
      }
    }
    this.save(reg);
  }

  /** Drop `id`'s cached status so the next check asks again now. */
  forget(id: string): void {
    this.status.delete(id);
  }

  /** Check `d` again now, bypassing the 30 s cache. */
  async test(d: DeviceInfo): Promise<DeviceInfo> {
    this.status.delete(d.id);
    return this.statusOf(d);
  }

  /** Pair a phone over Wi-Fi: `adb pair <ip:port> <code>`. */
  async pair(address: string, code: string): Promise<DeviceResult> {
    const r = new DeviceResult();
    const a = await run("adb", ["pair", address, code], "", 30000);
    return fill(r, a);
  }

  /** Reach a paired phone: `adb connect <ip:port>`. */
  async connect(address: string): Promise<DeviceResult> {
    const r = new DeviceResult();
    const a = await run("adb", ["connect", address], "", 30000);
    return fill(r, a);
  }

  /** Every grant written for `id`. */
  grantsOf(id: string): DeviceGrant[] {
    const out: DeviceGrant[] = [];
    for (const g of this.load().grants) if (g.device === id) out.push(g);
    return out;
  }

  /** The devices this run was allowed for its session only. */
  sessionAllowed(): string[] {
    const out: string[] = [];
    this.sessionGrants.forEach((id: string) => out.push(id));
    return out;
  }

  /** Look a peer up on the LAN and save what it answers; the address to retry at, "" when nothing was found. */
  private async refreshPeer(d: DeviceInfo): Promise<string> {
    if (!d.id.startsWith("peer-")) return "";
    const id = d.id.slice(5);
    const peers = new PairedPeers(this.root);
    const peer = peers.find(id);
    if (peer === null) return "";
    const address = await this.lookup.find(peer.host, peer.name);
    if (address === null) return "";
    const nextHost = address.host.length > 0 ? address.host : peer.host;
    peers.update(id, address.address, nextHost);
    d.host = nextHost;
    d.address = nextHost.length > 0 ? nextHost : address.address;
    return d.address;
  }

  /** Run `command` against `d`'s address; a connect failure to a peer looks it up and retries once. */
  private async reach(d: DeviceInfo, command: string, argsOf: (target: string) => string[], timeoutMs: number): Promise<{ code: number; out: string; err: string; timedOut: boolean; target: string }> {
    let target = d.address;
    let a = await run(command, argsOf(target), "", timeoutMs);
    if (!connectFailure(a)) return { code: a.code, out: a.out, err: a.err, timedOut: a.timedOut, target: target };
    const next = await this.refreshPeer(d);
    if (next.length === 0) return { code: a.code, out: a.out, err: a.err, timedOut: a.timedOut, target: target };
    target = next;
    a = await run(command, argsOf(target), "", timeoutMs);
    return { code: a.code, out: a.out, err: a.err, timedOut: a.timedOut, target: target };
  }

  /** The SSH target of a `vm` device's host: "" for this machine, else the `via` device's address. */
  private vmHostOf(d: DeviceInfo): string {
    if (d.via.length === 0) return "";
    const via = this.find(d.via);
    return via !== null ? via.address : d.via;
  }

  private vmManagerOf(d: DeviceInfo): VmManager {
    if (this.vmManager !== null) return this.vmManager;
    return makeManager(this.vmHostOf(d), homedir());
  }

  private vmTargetOf(d: DeviceInfo): VmSshTarget {
    const manager = this.vmManagerOf(d);
    const t = new VmSshTarget();
    t.key = manager.keyPath(d.address);
    t.knownHosts = manager.knownHostsFor(d.address);
    t.port = d.port;
    t.jump = manager.jump;
    t.controlPath = this.controlPathOf(d);
    return t;
  }

  /** The control socket that shares one SSH connection for `d` (REMOTE.md, "What crosses a link"). */
  controlPathOf(d: DeviceInfo): string {
    return controlPathFor(d.id, this.root);
  }

  /** The ssh options an `ssh` device's commands run with, sharing its connection; the target follows. */
  sshOptionsOf(d: DeviceInfo, connectTimeoutSec: number): string[] {
    const args: string[] = [
      "-o", "BatchMode=yes",
      "-o", "ConnectTimeout=" + String(connectTimeoutSec),
      "-o", "ForwardAgent=no",
      "-o", "ForwardX11=no",
    ];
    for (const option of controlOptions(this.controlPathOf(d))) args.push(option);
    return args;
  }

  /** The ssh destination and options of `d`, for the long-lived commands a client-held process runs. */
  linkOf(d: DeviceInfo): SshLink {
    const link = new SshLink();
    link.kind = d.kind;
    if (d.kind === "vm") {
      const t = this.vmTargetOf(d);
      for (const option of sshOptions(t)) link.options.push(option);
      link.destination = "agent@127.0.0.1";
    } else {
      for (const option of this.sshOptionsOf(d, 8)) link.options.push(option);
      link.destination = d.address;
    }
    return link;
  }

  /** The argv that runs one long-lived command on `d`, sharing its connection and its forwards. */
  deviceSpawnArgv(d: DeviceInfo, remoteCommand: string[], forwards: Forward[]): string[] {
    return spawnArgvFor(this.linkOf(d), remoteCommand, forwards);
  }

  /** The argv that closes the shared connection to `d`. */
  controlExit(d: DeviceInfo): string[] {
    return controlExitFor(this.linkOf(d));
  }

  /** The forwards open now: a device's loopback port reached here (REMOTE.md, "Previews"). */
  forwards(): DeviceForward[] {
    const out: DeviceForward[] = [];
    for (const f of this.openForwards) out.push(f);
    return out;
  }

  /** The forwards open on `device`. */
  forwardsOf(device: string): DeviceForward[] {
    const out: DeviceForward[] = [];
    for (const f of this.openForwards) if (f.device === device) out.push(f);
    return out;
  }

  /** Run one ssh command for a forward, over a `vm` device's runner when it has one. */
  private async forwardRun(d: DeviceInfo, args: string[], timeoutMs: number): Promise<{ code: number; out: string; err: string }> {
    if (d.kind === "vm") {
      const a = await this.vmCommand.run("ssh", args, timeoutMs);
      return { code: a.code, out: a.out, err: a.err };
    }
    const a = await run("ssh", args, "", timeoutMs);
    return { code: a.code, out: a.out, err: a.err };
  }

  /**
   * Open a forward from `remotePort` on `d` to `localPort` here (0 lets lightcode pick a free one),
   * over the device's shared connection, adding it to a connection already up or making one. Only
   * loopback on both ends. Answers the forward; throws why it could not.
   */
  async forward(d: DeviceInfo, remotePort: number, localPort: number = 0): Promise<DeviceForward> {
    if (d.kind !== "ssh" && d.kind !== "vm") throw new Error("a port forward runs on an ssh or vm device");
    if (!isPort(remotePort)) throw new Error("the remote port must be 1-65535");
    if (!Number.isInteger(localPort) || localPort < 0 || localPort > 65535) throw new Error("the local port must be 0-65535");
    for (const f of this.openForwards) if (f.device === d.id && f.remote === remotePort) return f;
    const local = localPort === 0 ? await freeLocalPort() : localPort;
    const spec = forwardSpec(remotePort, local);
    const link = this.linkOf(d);
    const up = await this.forwardRun(d, controlCheck(link), 20000);
    if (up.code !== 0) {
      const master = await this.startForwardMaster(d, link, spec);
      if (master.length > 0) throw new Error(master);
    } else {
      const added = await this.forwardRun(d, forwardAddArgv(link, spec), 20000);
      if (added.code !== 0) throw new Error(added.err.trim().length > 0 ? added.err.trim() : "ssh could not open the forward");
    }
    const f = new DeviceForward();
    f.device = d.id;
    f.remote = remotePort;
    f.local = local;
    f.since = Date.now();
    f.spec = spec;
    this.openForwards.push(f);
    return f;
  }

  /** Make the shared connection with the forward on it; "" when it came up, else why not. */
  private startForwardMaster(d: DeviceInfo, link: SshLink, spec: string): Promise<string> {
    return new Promise((resolve) => {
      let why = "";
      let done = false;
      let child: ChildProcess;
      try {
        child = spawn("ssh", forwardStartArgv(link, spec).slice(1), { stdio: ["ignore", "ignore", "pipe"] });
      } catch (e) {
        resolve(errorMessage(e, "cannot start ssh"));
        return;
      }
      const key = d.id;
      const finish = (text: string): void => {
        if (done) return;
        done = true;
        clearInterval(timer);
        if (text.length > 0) {
          try {
            child.kill();
          } catch {}
          resolve(text);
          return;
        }
        this.forwardMasters.set(key + "|" + spec, child);
        resolve("");
      };
      child.stderr?.on("data", (chunk: Buffer) => {
        why += chunk.toString("utf8");
      });
      child.on("exit", (code: number | null) => {
        if (code !== 0) finish(why.trim().length > 0 ? why.trim() : "ssh exited with " + String(code));
      });
      const timer = setInterval(() => {
        void this.forwardRun(d, controlCheck(link), 10000).then((a: { code: number; err: string }) => {
          if (a.code === 0) finish("");
          else if (why.trim().length > 0) finish(why.trim());
        });
      }, 100);
      setTimeout(() => finish(why.trim().length > 0 ? why.trim() : "the shared connection did not come up"), 20000);
    });
  }

  /** Close the forward of `d` for `remotePort`; false when none was open. */
  async unforward(d: DeviceInfo, remotePort: number): Promise<boolean> {
    let at = -1;
    for (let i = 0; i < this.openForwards.length; i++) if (this.openForwards[i].device === d.id && this.openForwards[i].remote === remotePort) at = i;
    if (at < 0) return false;
    const f = this.openForwards[at];
    this.openForwards.splice(at, 1);
    const link = this.linkOf(d);
    const a = await this.forwardRun(d, forwardCancelArgv(link, f.spec), 20000);
    const master = this.forwardMasters.get(d.id + "|" + f.spec);
    if (master !== undefined) {
      this.forwardMasters.delete(d.id + "|" + f.spec);
      try {
        master.kill();
      } catch {}
    }
    if (a.code !== 0) throw new Error(a.err.trim().length > 0 ? a.err.trim() : "ssh could not close the forward");
    return true;
  }

  /** Close every forward now, synchronously, as the process ends. */
  private closeForwardsNow(): void {
    const list: DeviceForward[] = this.openForwards.slice();
    this.openForwards.length = 0;
    for (const f of list) {
      const d = this.find(f.device);
      if (d === null) continue;
      try {
        spawnSync("ssh", forwardCancelArgv(this.linkOf(d), f.spec).slice(1), { timeout: 5000, stdio: "ignore" });
      } catch {}
    }
    this.forwardMasters.forEach((child: ChildProcess) => {
      try {
        child.kill();
      } catch {}
    });
    this.forwardMasters.clear();
  }

  /** The ssh argv a `vm` device's commands use (REMOTE.md, "Virtual machines on a host"). */
  vmSshArgs(d: DeviceInfo): string[] {
    return sshArgsFor(this.vmTargetOf(d));
  }

  /** Make a `vm` device answer (start it, wait for SSH); "" when it can be reached, else why not. */
  async ensure(d: DeviceInfo): Promise<string> {
    if (d.kind !== "vm") return "";
    const ready = await this.vmReady(d);
    return ready.ok ? "" : ready.why;
  }

  /** Start a stopped `vm` device and wait for its SSH; the line to say so, or why not. */
  private async vmReady(d: DeviceInfo): Promise<{ ok: boolean; note: string; why: string }> {
    const manager = this.vmManagerOf(d);
    const name = d.address;
    try {
      const info = await manager.status(name);
      if (info === null) return { ok: false, note: "", why: "no VM named " + name + " on its host" };
      if (info.running) return { ok: true, note: "", why: "" };
      await manager.up(name);
      const key = manager.keyPath(name);
      const up = await manager.waitSsh(name, key, 120000);
      if (!up) return { ok: false, note: "", why: "the VM did not answer SSH in 2 minutes" };
      return { ok: true, note: "started " + name + " and waited for SSH\n", why: "" };
    } catch (e) {
      return { ok: false, note: "", why: errorMessage(e, "could not start the VM") };
    }
  }

  private async statusOf(d: DeviceInfo): Promise<DeviceInfo> {
    const now = Date.now();
    const cached = this.status.get(d.id);
    if (cached !== undefined && now - cached.atMs < CACHE_MS) {
      const copy = this.clone(cached.info);
      copy.trusted = d.trusted;
      copy.role = d.role;
      copy.name = d.name.length > 0 ? d.name : copy.name;
      return copy;
    }
    const info = this.clone(d);
    info.lastSeenMs = now;
    if (d.kind === "local") {
      info.online = true;
      info.os = process.platform;
      info.state = "";
      info.model = "";
    } else if (d.kind === "ssh") {
      const r = await this.reach(d, "ssh", (target: string) => this.sshOptionsOf(d, 5).concat(target, "uname -sm; sw_vers -productVersion 2>/dev/null || cat /etc/os-release"), 8000);
      info.address = d.address;
      info.host = d.host;
      info.online = r.code === 0;
      if (info.online) {
        const lines = r.out.split("\n").map((l: string) => l.trim()).filter((l: string) => l.length > 0);
        info.model = lines.length > 0 ? lines[0].slice(0, STATUS_MAX) : "";
        info.os = lines.length > 1 ? lines[1].slice(0, STATUS_MAX) : "";
        const osr = r.out.match(/PRETTY_NAME="?([^"\n]+)"?/);
        if (osr !== null) info.os = osr[1].slice(0, STATUS_MAX);
      }
    } else if (d.kind === "vm") {
      const manager = this.vmManagerOf(d);
      try {
        const vm = await manager.status(d.address);
        if (vm === null) {
          info.online = false;
          info.state = "missing";
        } else if (!vm.running) {
          info.online = false;
          info.state = "stopped";
        } else {
          info.state = "running";
          const a = await this.vmCommand.run("ssh", this.vmSshArgs(d).concat("uname -sm; sw_vers -productVersion 2>/dev/null || cat /etc/os-release"), 8000);
          info.online = a.code === 0;
          if (info.online) {
            const lines = a.out.split("\n").map((l: string) => l.trim()).filter((l: string) => l.length > 0);
            info.model = lines.length > 0 ? lines[0].slice(0, STATUS_MAX) : "";
            info.os = lines.length > 1 ? lines[1].slice(0, STATUS_MAX) : "";
            const osr = a.out.match(/PRETTY_NAME="?([^"\n]+)"?/);
            if (osr !== null) info.os = osr[1].slice(0, STATUS_MAX);
          }
        }
      } catch {
        info.online = false;
        info.state = "host unreachable";
      }
    } else {
      const listed = await adbDevices(d.via);
      let state = "";
      for (const a of listed) if (a.serial === d.address) state = a.state;
      if (state.length === 0 && d.address.includes(":")) {
        const via = d.via.length > 0 ? "ssh " + d.via + " " : "";
        await run("sh", ["-c", via + "adb connect " + q(d.address)], "", 8000);
        const again = await adbDevices(d.via);
        for (const a of again) if (a.serial === d.address) state = a.state;
      }
      if (state.length === 0) {
        const fast = await fastbootSerials();
        if (fast.includes(d.address)) state = "fastboot";
      }
      info.state = state;
      info.online = state.length > 0 && state !== "offline";
      if (info.online && state !== "fastboot") {
        const model = await adb(d, ["getprop", "ro.product.model"]);
        const version = await adb(d, ["getprop", "ro.build.version.release"]);
        info.model = model.out.trim().slice(0, STATUS_MAX);
        info.os = version.out.trim();
      }
    }
    info.lastSeenMs = now;
    const cache = { atMs: now, info: this.clone(info) };
    this.status.set(d.id, cache);
    return info;
  }

  private clone(d: DeviceInfo): DeviceInfo {
    const c = new DeviceInfo();
    c.id = d.id;
    c.name = d.name;
    c.kind = d.kind;
    c.address = d.address;
    c.host = d.host;
    c.via = d.via;
    c.port = d.port;
    c.role = d.role;
    c.online = d.online;
    c.model = d.model;
    c.os = d.os;
    c.state = d.state;
    c.lastSeenMs = d.lastSeenMs;
    c.trusted = d.trusted;
    return c;
  }

  /** Run a shell line on `d`; "" or why not in `why`. */
  async runOn(d: DeviceInfo, command: string, cwd: string, timeoutMs: number): Promise<DeviceResult> {
    const r = new DeviceResult();
    if (d.kind === "local") {
      const a = await run("sh", ["-c", command], cwd, timeoutMs);
      return fill(r, a);
    }
    const line = cwd.length > 0 ? "cd " + q(cwd) + " && " + command : command;
    if (d.kind === "ssh") {
      const a = await this.reach(d, "ssh", (target: string) => this.sshOptionsOf(d, 8).concat(target, line), timeoutMs);
      return fill(r, { code: a.code, out: a.out, err: a.err, timedOut: a.timedOut });
    }
    if (d.kind === "vm") {
      const ready = await this.vmReady(d);
      if (!ready.ok) {
        r.why = ready.why;
        return r;
      }
      const a = await this.vmCommand.run("ssh", this.vmSshArgs(d).concat(line), timeoutMs);
      fill(r, a);
      r.out = cut(ready.note + r.out);
      return r;
    }
    if (d.via.length > 0) {
      const remote = "adb -s " + q(d.address) + " shell " + line;
      const a = await run("ssh", ["-o", "BatchMode=yes", d.via, remote], "", timeoutMs);
      return fill(r, a);
    }
    const a = await run("adb", ["-s", d.address, "shell", line], "", timeoutMs);
    return fill(r, a);
  }

  /** Copy `from` to `to` on `d` (`push`), or back (`pull`). */
  async copy(d: DeviceInfo, push: boolean, from: string, to: string): Promise<DeviceResult> {
    const r = new DeviceResult();
    if (d.kind === "local") {
      const a = push ? await run("cp", [from, to], "", 60000) : await run("cp", [from, to], "", 60000);
      return fill(r, a);
    }
    if (d.kind === "android") {
      if (d.via.length > 0) {
        const remote = "adb -s " + q(d.address) + " " + (push ? "push " + q(from) + " " + q(to) : "pull " + q(from) + " " + q(to));
        const a = await run("ssh", ["-o", "BatchMode=yes", d.via, remote], "", 120000);
        return fill(r, a);
      }
      const a = push ? await run("adb", ["-s", d.address, "push", from, to], "", 120000) : await run("adb", ["-s", d.address, "pull", from, to], "", 120000);
      return fill(r, a);
    }
    if (d.kind === "vm") {
      const ready = await this.vmReady(d);
      if (!ready.ok) {
        r.why = ready.why;
        return r;
      }
      const options = scpOptions(this.vmTargetOf(d));
      const a = push
        ? await this.vmCommand.run("scp", options.concat(["-r", from, "agent@127.0.0.1:" + to]), 120000)
        : await this.vmCommand.run("scp", options.concat(["-r", "agent@127.0.0.1:" + from, to]), 120000);
      fill(r, a);
      r.out = cut(ready.note + r.out);
      return r;
    }
    const options = this.sshOptionsOf(d, 8);
    const a = push
      ? await this.reach(d, "scp", (target: string) => options.concat(["-r", from, target + ":" + to]), 120000)
      : await this.reach(d, "scp", (target: string) => options.concat(["-r", target + ":" + from, to]), 120000);
    return fill(r, { code: a.code, out: a.out, err: a.err, timedOut: a.timedOut });
  }

  /** The phones `d` sees over adb and fastboot, as candidates attached through it (`via`); not added. */
  async scan(d: DeviceInfo): Promise<DeviceInfo[]> {
    const out: DeviceInfo[] = [];
    let via = "";
    if (d.kind === "local") {
      via = "";
    } else if (d.kind === "ssh") {
      if (d.id.startsWith("peer-")) await this.reach(d, "ssh", (target: string) => this.sshOptionsOf(d, 5).concat(target, "true"), 5000);
      via = d.address;
    } else {
      return out;
    }
    const seen = new Set<string>();
    for (const a of await adbDevices(via)) {
      if (seen.has(a.serial)) continue;
      seen.add(a.serial);
      const c = new DeviceInfo();
      c.id = a.serial;
      c.name = a.model.length > 0 ? a.model : a.serial;
      c.kind = "android";
      c.address = a.serial;
      c.via = d.kind === "ssh" ? d.id : "";
      c.state = a.state;
      out.push(c);
    }
    for (const serial of await fastbootSerials(via)) {
      if (seen.has(serial)) continue;
      seen.add(serial);
      const c = new DeviceInfo();
      c.id = serial;
      c.name = serial;
      c.kind = "android";
      c.address = serial;
      c.via = d.kind === "ssh" ? d.id : "";
      c.state = "fastboot";
      out.push(c);
    }
    return out;
  }

  /** Copy the session's project `folder` to SSH or `vm` device `d` with rsync; answers its folder there. */
  async syncTo(d: DeviceInfo, folder: string): Promise<DeviceResult> {
    const r = new DeviceResult();
    if (d.kind !== "ssh" && d.kind !== "vm") {
      r.why = "the project is copied only to an ssh device";
      return r;
    }
    if (folder.length === 0) {
      r.why = "the session has no project folder";
      return r;
    }
    let note = "";
    const sshLine = d.kind === "vm" ? sshCommand(this.vmTargetOf(d)) : ["ssh"].concat(this.sshOptionsOf(d, 8)).join(" ");
    if (d.kind === "vm") {
      const ready = await this.vmReady(d);
      if (!ready.ok) {
        r.why = ready.why;
        return r;
      }
      note = ready.note;
    }
    const name = basename(folder);
    const remote = "~/lightcode-devices/" + name;
    let madeCode = 0;
    let madeErr = "";
    if (d.kind === "vm") {
      const made = await this.vmCommand.run("ssh", sshArgsFor(this.vmTargetOf(d)).concat("mkdir -p ~/" + q("lightcode-devices/" + name)), 20000);
      madeCode = made.code;
      madeErr = made.err;
    } else {
      const made = await this.reach(d, "ssh", (target: string) => this.sshOptionsOf(d, 5).concat(target, "mkdir -p ~/" + q("lightcode-devices/" + name)), 20000);
      madeCode = made.code;
      madeErr = made.err;
    }
    if (madeCode !== 0) {
      r.code = madeCode;
      r.err = cut(madeErr);
      r.why = "could not make the folder on the device";
      return r;
    }
    const repo = await run("git", ["-C", folder, "rev-parse", "--is-inside-work-tree"], "", 20000);
    let listPath = "";
    let listDir = "";
    try {
      let filesFrom = false;
      if (repo.code === 0) {
        const listed = await run("git", ["-C", folder, "ls-files", "--cached", "--others", "--exclude-standard"], "", 60000);
        if (listed.code !== 0) {
          r.code = listed.code;
          r.err = cut(listed.err);
          r.why = "could not list the project's files";
          return r;
        }
        listDir = mkdtempSync(join(tmpdir(), "lightcode-sync-"));
        listPath = join(listDir, "files");
        writeFileSync(listPath, listed.out);
        filesFrom = true;
      }
      const argsOf = (target: string): string[] => {
        if (filesFrom) return ["-az", "--delete", "-e", sshLine, "--files-from=" + listPath, folder + "/", target + ":" + remote + "/"];
        return ["-az", "--delete", "-e", sshLine, "--exclude", "node_modules", "--exclude", ".git", "--exclude", "dist", "--exclude", "target", folder + "/", target + ":" + remote + "/"];
      };
      if (d.kind === "vm") {
        fill(r, await this.vmCommand.run("rsync", argsOf("agent@127.0.0.1"), 300000));
      } else {
        const copied = await this.reach(d, "rsync", argsOf, 300000);
        fill(r, { code: copied.code, out: copied.out, err: copied.err, timedOut: copied.timedOut });
      }
      if (!r.ok) {
        r.why = "rsync failed";
        return r;
      }
    } finally {
      if (listDir.length > 0) rmSync(listDir, { recursive: true, force: true });
    }
    r.out = note + remote;
    return r;
  }
}

const fill = (r: DeviceResult, a: { code: number; out: string; err: string; timedOut: boolean }): DeviceResult => {
  r.code = a.code;
  r.out = cut(a.out);
  r.err = cut(a.err);
  r.ok = a.code === 0;
  return r;
};

/** An adb command for `d`, over its via device's SSH when it is attached there. */
const adb = async (d: DeviceInfo, args: string[]): Promise<{ code: number; out: string; err: string; timedOut: boolean }> => {
  if (d.via.length > 0) {
    const line = "adb -s " + q(d.address) + " " + args.map((a: string) => q(a)).join(" ");
    return run("ssh", ["-o", "BatchMode=yes", d.via, line], "", 8000);
  }
  return run("adb", ["-s", d.address].concat(args), "", 8000);
};
