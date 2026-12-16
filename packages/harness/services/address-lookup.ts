// Finding a machine on the LAN by its advertised SSH service when a stored address stopped working:
// avahi on Linux, dns-sd and dscacheutil on macOS, each bounded to a short window. The pure parsers
// are tested on recorded output; nothing here is git's.
import { SpawnOptions, spawnCapped } from "@lightstart/lib/process.ts";
import { isPrivateAddress } from "../http/http.ts";

/** An interface that is no way to reach another machine: the loopback, a libvirt or docker bridge, a veth or tunnel. */
const virtualInterface = (iface: string): boolean => iface === "lo" || /^(virbr|docker|br-|veth|tun|tap|utun|awdl|llw)/.test(iface);

/** A reachable address scores highest: a private IPv4 on a real interface, then a private IPv4 anywhere, then a private IPv6, then the loopback, then anything. */
export const addressScore = (address: string, iface: string): number => {
  if (address.length === 0) return 0;
  if (address === "127.0.0.1" || address === "::1") return 1;
  if (address.includes(":")) return isPrivateAddress(address) ? 2 : 1;
  if (!isPrivateAddress(address)) return 1;
  return virtualInterface(iface) ? 3 : 4;
};

export const better = (a: string, b: string): boolean => addressScore(a, "") > addressScore(b, "");

/** The IPv4 addresses `dscacheutil -q host -a name <host>` lists (`ip_address: …` lines). */
export const parseDscacheutil = (text: string): string[] => {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*ip_address:\s*(\S+)/.exec(line);
    if (m !== null) out.push(m[1]);
  }
  return out;
};

/** An SSH service mDNS advertises: the instance name, the host it resolves to and an address. */
export class SshService {
  readonly name: string;
  readonly host: string;
  readonly address: string;

  constructor(name: string, host: string, address: string) {
    this.name = name;
    this.host = host;
    this.address = address;
  }
}

/** A name reduced to lowercase letters and digits, so "Alan’s MacBook Pro" matches "Alans-MacBook-Pro.local". */
export const nameKey = (text: string): string => text.toLowerCase().replace(/\.local\.?$/, "").replace(/[^a-z0-9]+/g, "");

/** `avahi-browse -rtp _ssh._tcp` (Linux): one `=` line per interface; one service per host, at its best address. */
export const parseSshAvahi = (text: string): SshService[] => {
  const byHost = new Map<string, SshService>();
  const scores = new Map<string, number>();
  for (const line of text.split("\n")) {
    if (!line.startsWith("=;")) continue;
    const f = line.split(";");
    if (f.length < 9) continue;
    const host = f[6];
    const address = f[7];
    if (host.length === 0 || address.length === 0) continue;
    const score = addressScore(address, f[1]);
    const had = scores.get(host);
    if (had === undefined || score > had) {
      byHost.set(host, new SshService(f[3], host, address));
      scores.set(host, score);
    }
  }
  return Array.from(byHost.values());
};

/** The host and address a lookup found for a peer. */
export class FoundAddress {
  readonly host: string;
  readonly address: string;

  constructor(host: string, address: string) {
    this.host = host;
    this.address = address;
  }
}

const pickSsh = (services: SshService[], host: string, name: string): FoundAddress | null => {
  const wantHost = nameKey(host);
  if (wantHost.length > 0) {
    for (const s of services) if (nameKey(s.host) === wantHost) return new FoundAddress(s.host, s.address);
  }
  const wantName = nameKey(name);
  if (wantName.length === 0) return null;
  for (const s of services) if (nameKey(s.name) === wantName || nameKey(s.host) === wantName) return new FoundAddress(s.host, s.address);
  return null;
};

/**
 * Looking a peer up by its SSH advertisement when an address stopped working: avahi on Linux,
 * dns-sd and dscacheutil on macOS, each bounded to a short window. The daemon's own browse finds a
 * peer only while its lightcode runs; this finds the machine whenever it advertises SSH.
 */
export class AddressLookup {
  /** Milliseconds a browse may take. */
  windowMs = 4000;

  async find(host: string, name: string): Promise<FoundAddress | null> {
    return process.platform === "darwin" ? this.findDarwin(host, name) : this.findAvahi(host, name);
  }

  private async findAvahi(host: string, name: string): Promise<FoundAddress | null> {
    const o = new SpawnOptions();
    o.timeoutMs = this.windowMs + 2000;
    const run = await spawnCapped("avahi-browse", ["-rtp", "_ssh._tcp"], o);
    if (run.error.length > 0) return null;
    return pickSsh(parseSshAvahi(run.text), host, name);
  }

  private async findDarwin(host: string, name: string): Promise<FoundAddress | null> {
    if (host.length > 0) {
      const found = await this.resolve(host);
      if (found !== null) return found;
    }
    return pickSsh(await this.browseDarwin(), host, name);
  }

  /** `dscacheutil -q host -a name <host>`: the host again with its best IPv4. */
  private async resolve(host: string): Promise<FoundAddress | null> {
    const o = new SpawnOptions();
    o.timeoutMs = 3000;
    const run = await spawnCapped("dscacheutil", ["-q", "host", "-a", "name", host], o);
    if (run.error.length > 0) return null;
    let best = "";
    for (const a of parseDscacheutil(run.text)) if (better(a, best)) best = a;
    return best.length > 0 ? new FoundAddress(host, best) : null;
  }

  /** `dns-sd -B _ssh._tcp` lists instances (it never exits, so it is killed after the window), each looked up with `-L`. */
  private async browseDarwin(): Promise<SshService[]> {
    const o = new SpawnOptions();
    o.timeoutMs = this.windowMs;
    const run = await spawnCapped("dns-sd", ["-B", "_ssh._tcp"], o);
    const out: SshService[] = [];
    if (run.error.length > 0) return out;
    for (const raw of run.text.split("\n")) {
      const at = raw.indexOf(" Add ");
      if (at < 0) continue;
      const instance = raw.slice(at + 5).trim();
      if (instance.length === 0) continue;
      const found = await this.resolveInstance(instance);
      if (found !== null) out.push(found);
    }
    return out;
  }

  private async resolveInstance(instance: string): Promise<SshService | null> {
    const o = new SpawnOptions();
    o.timeoutMs = this.windowMs;
    const run = await spawnCapped("dns-sd", ["-L", instance, "_ssh._tcp"], o);
    if (run.error.length > 0) return null;
    const m = /can be reached at (\S+?):(\d+)/.exec(run.text);
    if (m === null) return null;
    const host = m[1].replace(/\.$/, "");
    const found = await this.resolve(host);
    return found === null ? null : new SshService(instance, host, found.address);
  }
}
