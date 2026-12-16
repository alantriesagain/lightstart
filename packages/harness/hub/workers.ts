// The workers the hub knows (REMOTE.md, "Nodes"): every registered `ssh` or `vm` device is asked
// `lightcode --node-info` over its shared connection, and what it answers is the list `/api/workers`
// serves. A poll runs one device at a time from a timer, never more than one poll at once, and a
// stopped VM is left alone rather than started. A device that stops answering keeps its last answer
// with `stale` set; one that never answered is not listed.
import { parseJson } from "@lightstart/lib/json.ts";
import { trail } from "@lightstart/lib/log.ts";
import { DeviceInfo, DeviceResult, Devices } from "../services/devices.ts";
import { WorkerInfo } from "./protocol.ts";

/** How long one device gets to answer `--node-info`. */
const POLL_TIMEOUT_MS = 15000;
/** The command a worker answers with, run in its home by the shell. */
const NODE_INFO_COMMAND = '"$HOME/.local/bin/lightcode" --node-info';

/** How long between polls unless the hub says otherwise. */
export const WORKERS_INTERVAL_MS = 30000;

export class Workers {
  readonly devices: Devices;
  readonly intervalMs: number;
  /** The command run per device; a test replaces it so no SSH is needed. */
  runNodeInfo: ((device: DeviceInfo) => Promise<DeviceResult>) | null = null;
  private readonly infos = new Map<string, WorkerInfo>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor(storeRoot: string, intervalMs = WORKERS_INTERVAL_MS) {
    this.devices = new Devices(storeRoot);
    this.intervalMs = intervalMs > 0 ? intervalMs : WORKERS_INTERVAL_MS;
  }

  /** The workers that have answered at least once, in the registry's order. */
  list(): WorkerInfo[] {
    const out: WorkerInfo[] = [];
    for (const d of this.devices.registered()) {
      const info = this.infos.get(d.id);
      if (info !== undefined) out.push(info);
    }
    return out;
  }

  /** Start polling: once now, then every interval, each poll in its own trail. */
  start(): void {
    if (this.timer !== null) return;
    this.pollFromTimer();
    this.timer = setInterval(() => this.pollFromTimer(), this.intervalMs);
  }

  stop(): void {
    const timer = this.timer;
    this.timer = null;
    if (timer !== null) clearInterval(timer);
  }

  private pollFromTimer(): void {
    const depth = trail.enter("hub", "workers poll");
    void this.pollNow().finally(() => trail.leave(depth));
  }

  /** Ask every eligible device once; a poll already running is left to finish. */
  async pollNow(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const d of this.devices.registered()) {
        if (d.kind !== "ssh" && d.kind !== "vm") continue;
        await this.pollDevice(d);
      }
    } finally {
      this.polling = false;
    }
  }

  private async pollDevice(d: DeviceInfo): Promise<void> {
    if (d.kind === "vm" && !(await this.vmRunning(d))) return;
    let result: DeviceResult;
    try {
      const fn = this.runNodeInfo;
      result = fn !== null ? await fn(d) : await this.devices.runOn(d, NODE_INFO_COMMAND, "", POLL_TIMEOUT_MS);
    } catch {
      result = new DeviceResult();
    }
    const name = d.name.length > 0 ? d.name : d.id;
    const now = Date.now();
    const info = result.ok ? WorkerInfo.fromNodeInfo(d.id, name, d.kind, now, parseJson(result.out)) : null;
    if (info !== null) {
      this.infos.set(d.id, info);
      return;
    }
    const previous = this.infos.get(d.id);
    if (previous !== undefined) {
      previous.online = false;
      previous.stale = true;
    }
  }

  /** Whether a `vm` device is up, read without starting it; a stopped or missing one is not polled. */
  private async vmRunning(d: DeviceInfo): Promise<boolean> {
    try {
      const status = await this.devices.test(d);
      return status.state !== "stopped" && status.state !== "missing";
    } catch {
      return false;
    }
  }
}
