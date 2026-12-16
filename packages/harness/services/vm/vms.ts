// VMs on a host (REMOTE.md, "Virtual machines on a host"): make one from a Debian cloud image, start,
// stop, ask about, destroy it, and wait for its SSH. Every step is a script through VmHost, built from
// plan.ts; the client's own key lives under ~/.lightcode/vms/keys/.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { num, parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { spawnCapped, SpawnOptions } from "@lightstart/lib/process.ts";
import { VmHost, VmRunResult } from "./host.ts";
import { parseHostFacts, probeScript, HostFacts } from "./probe.ts";
import {
  cloudImageFor,
  imageFileFor,
  isoCommand,
  metaData,
  nextPort,
  overlayCommand,
  qemuCommand,
  shellQuote,
  userData,
  VmPaths,
  VmSpec,
} from "./plan.ts";
import { identity } from "../../identity.ts";

/** A VM as its vm.json holds it, and whether its pid answers. */
export class VmInfo {
  name = "";
  arch = "";
  port = 0;
  memory = 0;
  cpus = 0;
  created = "";
  /** Read from the host's pid file; not written to vm.json. */
  running = false;

  static parse(v: unknown): VmInfo | null {
    const r = recordOf(v);
    if (r === null) return null;
    const info = new VmInfo();
    info.name = str(r["name"]);
    info.arch = str(r["arch"]);
    info.port = num(r["port"], 0);
    info.memory = num(r["memory"], 0);
    info.cpus = num(r["cpus"], 0);
    info.created = str(r["created"]);
    return info.name.length > 0 ? info : null;
  }

  toJson(): unknown {
    const v: unknown = {
      name: this.name,
      arch: this.arch,
      port: this.port,
      memory: this.memory,
      cpus: this.cpus,
      created: this.created,
    };
    return v;
  }
}

const detail = (r: VmRunResult): string => {
  const err = r.err.trim();
  return err.length > 0 ? err : "exit code " + String(r.code);
};

const pidScript = (pidPath: string): string => {
  return [
    "p=''",
    "if [ -f " + shellQuote(pidPath) + " ]; then p=$(cat " + shellQuote(pidPath) + " 2>/dev/null || true); fi",
    "if [ -n \"$p\" ] && kill -0 \"$p\" 2>/dev/null; then echo alive; else echo dead; fi",
  ].join("\n");
};

const stopScript = (pidPath: string): string => {
  return [
    "p=''",
    "if [ -f " + shellQuote(pidPath) + " ]; then p=$(cat " + shellQuote(pidPath) + " 2>/dev/null || true); fi",
    "if [ -z \"$p\" ] || ! kill -0 \"$p\" 2>/dev/null; then rm -f " + shellQuote(pidPath) + "; echo stopped; exit 0; fi",
    "kill -TERM \"$p\" 2>/dev/null || true",
    "i=0",
    "while kill -0 \"$p\" 2>/dev/null && [ \"$i\" -lt 20 ]; do sleep 0.5; i=$((i + 1)); done",
    "if kill -0 \"$p\" 2>/dev/null; then kill -KILL \"$p\" 2>/dev/null || true; fi",
    "rm -f " + shellQuote(pidPath),
    "echo stopped",
  ].join("\n");
};

const listScript = (): string => {
  return [
    "for f in \"$HOME\"/" + identity.storeFolder + "/vms/*/vm.json; do",
    "  [ -f \"$f\" ] || continue",
    "  printf '@@file %s\\n' \"$f\"",
    "  cat \"$f\"",
    "  printf '\\n'",
    "  d=$(dirname \"$f\")",
    "  if [ -f \"$d/qemu.pid\" ]; then",
    "    p=$(cat \"$d/qemu.pid\" 2>/dev/null || true)",
    "    if [ -n \"$p\" ] && kill -0 \"$p\" 2>/dev/null; then printf '@@running %s\\n' \"$d\"; fi",
    "  fi",
    "done",
  ].join("\n");
};

const writeScript = (path: string, text: string): string => {
  const encoded = Buffer.from(text, "utf8").toString("base64");
  return "printf '%s' " + shellQuote(encoded) + " | base64 -d > " + shellQuote(path);
};

/** The ssh waitSsh runs, its answer; a test replaces VmManager.sshRun. */
export type VmSshRun = (args: string[], timeoutMs: number) => Promise<VmRunResult>;

const cappedSsh = async (args: string[], timeoutMs: number): Promise<VmRunResult> => {
  const o = new SpawnOptions();
  o.timeoutMs = timeoutMs;
  o.maxBytes = 256 * 1024;
  const r = await spawnCapped("ssh", args, o);
  const result = new VmRunResult();
  result.code = r.timedOut || r.error.length > 0 ? -1 : r.code;
  result.out = r.text;
  result.err = r.error.length > 0 ? r.error : r.err;
  result.timedOut = r.timedOut;
  return result;
};

const portBusyScript = (port: number): string => {
  return [
    "p=" + String(port),
    "if command -v nc >/dev/null 2>&1; then",
    "  if nc -z 127.0.0.1 \"$p\" >/dev/null 2>&1; then echo busy; else echo free; fi",
    "else echo free; fi",
  ].join("\n");
};

export class VmManager {
  readonly host: VmHost;
  /** The client's home, where its keys and known_hosts live. */
  readonly clientHome: string;
  /**
   * The SSH target of the VM's host when it is remote, "" when local. waitSsh passes it to ssh as
   * -J, so a VM on a remote host is reached through that host; a link's channels run the same jump.
   */
  jump = "";
  /** How waitSsh runs ssh; a test replaces it. */
  sshRun: VmSshRun = cappedSsh;

  constructor(host: VmHost, clientHome: string) {
    this.host = host;
    this.clientHome = clientHome;
  }

  get clientRoot(): string {
    return join(this.clientHome, identity.storeFolder, "vms");
  }

  /**
   * The known_hosts of VM `name` on this host: a file per host and VM, since every VM answers at
   * 127.0.0.1 on its host and a port another VM may have had, so one shared file would refuse a new
   * VM's key as a changed one.
   */
  knownHostsFor(name: string): string {
    const host = this.jump.length > 0 ? this.jump : "local";
    const dir = join(this.clientRoot, "known_hosts");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    return join(dir, (host + "-" + name).replace(/[^A-Za-z0-9._-]/g, "_"));
  }

  /** Forget VM `name`'s host key (a VM made again has a new one). */
  forgetHostKey(name: string): void {
    rmSync(this.knownHostsFor(name), { force: true });
  }

  keyPath(name: string): string {
    return join(this.clientRoot, "keys", name);
  }

  /** The client's key for `name`, made when missing; answers its public key. */
  ensureKey(name: string): string {
    const key = this.keyPath(name);
    if (!existsSync(key)) {
      mkdirSync(join(this.clientRoot, "keys"), { recursive: true, mode: 0o700 });
      spawnSync(
        "ssh-keygen",
        ["-q", "-t", "ed25519", "-N", "", "-C", identity.name + "-vm-" + name, "-f", key],
        { stdio: "ignore" },
      );
    }
    return readFileSync(key + ".pub", "utf8").trim();
  }

  async probe(): Promise<HostFacts> {
    const r = await this.host.run(probeScript(), 30000);
    const facts = parseHostFacts(r.out);
    if (facts.os.length === 0 || facts.home.length === 0) {
      throw new Error("the host did not answer a probe: " + detail(r));
    }
    return facts;
  }

  /** Every VM on the host, its pid checked, in the order the glob lists them. */
  async list(): Promise<VmInfo[]> {
    const r = await this.host.run(listScript(), 30000);
    const infos: VmInfo[] = [];
    const running = new Set<string>();
    let buffer: string[] = [];
    let dir = "";
    let open = false;
    const flush = (): void => {
      if (!open) return;
      const info = VmInfo.parse(parseJson(buffer.join("\n")));
      if (info !== null) {
        info.running = running.has(dir);
        infos.push(info);
      }
      buffer = [];
      open = false;
    };
    for (const line of r.out.split("\n")) {
      if (line.startsWith("@@file ")) {
        flush();
        const file = line.slice("@@file ".length).trim();
        dir = file.slice(0, file.lastIndexOf("/"));
        open = true;
        continue;
      }
      if (line.startsWith("@@running ")) {
        running.add(line.slice("@@running ".length).trim());
        continue;
      }
      if (open) buffer.push(line);
    }
    flush();
    return infos;
  }

  async status(name: string): Promise<VmInfo | null> {
    for (const info of await this.list()) if (info.name === name) return info;
    return null;
  }

  private async choosePort(used: number[]): Promise<number> {
    let port = nextPort(used);
    for (let i = 0; i < 200; i++) {
      const r = await this.host.run(portBusyScript(port), 10000);
      if (r.out.trim() !== "busy") return port;
      port += 1;
    }
    return port;
  }

  async create(spec: VmSpec): Promise<VmInfo> {
    // A VM made again under a name answers with a new host key.
    this.forgetHostKey(spec.name);
    if (spec.name.length === 0) throw new Error("a VM needs a name");
    if (spec.publicKey.trim().length === 0) spec.publicKey = this.ensureKey(spec.name);
    const facts = await this.probe();
    if (facts.qemuSystem.length === 0) throw new Error("the host has no QEMU system binary for " + facts.arch);
    if (facts.qemuImg.length === 0) throw new Error("the host has no qemu-img beside QEMU");
    const image = cloudImageFor(facts);
    const paths = VmPaths.of(facts.home, spec.name, image.file);

    let r = await this.host.run(
      "mkdir -p " + shellQuote(paths.imagesDir) + " " + shellQuote(paths.dir) + " " + shellQuote(paths.seedDir),
      30000,
    );
    if (!r.ok) throw new Error("could not make the VM folders: " + detail(r));

    r = await this.host.run("test -f " + shellQuote(paths.image), 10000);
    if (!r.ok) {
      const temp = paths.image + ".part";
      if (spec.imageSource.length > 0) {
        if (this.jump.length > 0) throw new Error("--image needs a local host: " + spec.imageSource + " is a file on this machine");
        r = await this.host.run(
          "cp " + shellQuote(spec.imageSource) + " " + shellQuote(temp) + " && mv " + shellQuote(temp) + " " + shellQuote(paths.image),
          600000,
        );
        if (!r.ok) throw new Error("could not copy " + spec.imageSource + " into the image cache: " + detail(r));
      } else {
        r = await this.host.run(
          "curl -fL -o " + shellQuote(temp) + " " + shellQuote(image.url) + " && mv " + shellQuote(temp) + " " + shellQuote(paths.image),
          600000,
        );
        if (!r.ok) throw new Error("could not download " + image.url + ": " + detail(r));
      }
    }

    r = await this.host.run(overlayCommand(facts, paths, spec), 120000);
    if (!r.ok) throw new Error("could not make the disk overlay: " + detail(r));

    r = await this.host.run(writeScript(paths.userData, userData(spec)), 30000);
    if (!r.ok) throw new Error("could not write user-data: " + detail(r));
    r = await this.host.run(writeScript(paths.metaData, metaData(spec)), 30000);
    if (!r.ok) throw new Error("could not write meta-data: " + detail(r));
    const iso = isoCommand(facts, paths);
    if (iso.length === 0) throw new Error("the host has no ISO tool (genisoimage, xorriso, mkisofs or hdiutil)");
    r = await this.host.run("rm -f " + shellQuote(paths.seed) + " && " + iso, 120000);
    if (!r.ok) throw new Error("could not make the seed ISO: " + detail(r));

    const used: number[] = [];
    for (const info of await this.list()) used.push(info.port);
    const port = await this.choosePort(used);

    const info = new VmInfo();
    info.name = spec.name;
    info.arch = facts.arch;
    info.port = port;
    info.memory = spec.memory;
    info.cpus = spec.cpus;
    info.created = new Date().toISOString();
    r = await this.host.run(writeScript(paths.vmJson, JSON.stringify(info.toJson(), null, 2) + "\n"), 30000);
    if (!r.ok) throw new Error("could not write vm.json: " + detail(r));
    return info;
  }

  /** Start QEMU unless its pid still answers. */
  async up(name: string): Promise<VmInfo> {
    const info = await this.status(name);
    if (info === null) throw new Error("no VM named " + name);
    const facts = await this.probe();
    if (facts.qemuSystem.length === 0) throw new Error("the host has no QEMU system binary for " + facts.arch);
    const paths = VmPaths.of(facts.home, info.name, imageFileFor(info.arch));
    const pid = await this.host.run(pidScript(paths.pid), 10000);
    if (pid.out.trim() === "alive") {
      info.running = true;
      return info;
    }
    const started = await this.host.run(qemuCommand(facts, this.specOf(info), paths, info.port), 30000);
    if (!started.ok) throw new Error("could not start " + name + ": " + detail(started));
    info.running = true;
    return info;
  }

  private specOf(info: VmInfo): VmSpec {
    const spec = new VmSpec();
    spec.name = info.name;
    spec.memory = info.memory;
    spec.cpus = info.cpus;
    spec.diskGb = 40;
    return spec;
  }

  /** Stop the VM: a polite signal, then a kill after a wait. */
  async down(name: string): Promise<boolean> {
    const facts = await this.probe();
    const paths = VmPaths.of(facts.home, name, "");
    const before = await this.host.run(pidScript(paths.pid), 10000);
    const wasRunning = before.out.trim() === "alive";
    const r = await this.host.run(stopScript(paths.pid), 45000);
    if (!r.ok) throw new Error("could not stop " + name + ": " + detail(r));
    return wasRunning;
  }

  /** Stop the VM and remove its folder; the image cache stays. Answers the folder removed. */
  async destroy(name: string): Promise<string> {
    await this.down(name);
    const facts = await this.probe();
    const paths = VmPaths.of(facts.home, name, "");
    const r = await this.host.run("rm -rf " + shellQuote(paths.dir), 60000);
    if (!r.ok) throw new Error("could not remove " + name + ": " + detail(r));
    this.forgetHostKey(name);
    return paths.dir;
  }

  /**
   * Poll the VM's SSH until it answers or `timeoutMs` passes. The ssh runs on the client; when the
   * VM's host is remote, `jump` names it and ssh -J reaches the VM through it.
   */
  async waitSsh(name: string, key: string, timeoutMs: number, onPoll?: () => void): Promise<boolean> {
    const info = await this.status(name);
    if (info === null) throw new Error("no VM named " + name);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (onPoll !== undefined) onPoll();
      const args: string[] = [
        "-o", "BatchMode=yes",
        "-o", "StrictHostKeyChecking=accept-new",
        "-o", "UserKnownHostsFile=" + this.knownHostsFor(name),
        "-i", key,
        "-p", String(info.port),
      ];
      if (this.jump.length > 0) {
        args.push("-J", this.jump);
      }
      args.push("agent@127.0.0.1", "true");
      const r = await this.sshRun(args, Math.min(8000, Math.max(1000, deadline - Date.now())));
      if (r.code === 0) return true;
      await new Promise<void>((resolve) => setTimeout(resolve, 1000));
    }
    return false;
  }
}
