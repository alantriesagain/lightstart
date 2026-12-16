// How `--prepare` reaches a device: one command over its SSH, a file copied to its home, or a
// terminal on it whose input and output are the user's (REMOTE.md, "Preparing a worker"). A VM uses
// the shared ssh/scp options of src/services/vm/ssh.ts through Devices, so the jump and the VM's key
// come from the same place as every other call.
import { DeviceInfo, Devices } from "../devices.ts";

/** A command's output; `timedOut` is why a code may be missing. */
export class WorkerResult {
  code = 0;
  out = "";
  err = "";
  timedOut = false;
}

/** Runs a process on this machine; a test replaces it. */
export class WorkerProcess {
  run(_command: string, _args: string[], _timeoutMs: number): Promise<WorkerResult> {
    return Promise.resolve(new WorkerResult());
  }

  interactive(_command: string, _args: string[]): Promise<number> {
    return Promise.resolve(0);
  }
}

export class WorkerTransport {
  readonly devices: Devices;
  readonly device: DeviceInfo;
  readonly process: WorkerProcess;

  constructor(devices: Devices, device: DeviceInfo, process: WorkerProcess) {
    this.devices = devices;
    this.device = device;
    this.process = process;
  }

  private target(): string {
    return this.device.kind === "vm" ? "agent@127.0.0.1" : this.device.address;
  }

  /** The ssh options and target, without a command. */
  private sshBase(options: string[] = []): string[] {
    if (this.device.kind === "vm") return this.devices.vmSshArgs(this.device).slice(0, -1).concat(options, this.target());
    return ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8"].concat(options, [this.target()]);
  }

  /** The scp options, without a file. */
  private scpBase(): string[] {
    if (this.device.kind === "vm") {
      const args: string[] = [];
      const all = this.devices.vmSshArgs(this.device).slice(0, -1);
      for (const a of all) args.push(a === "-p" ? "-P" : a);
      args.push("-o", "BatchMode=yes");
      return args;
    }
    return ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8"];
  }

  /** Run a shell line on the device. */
  ssh(line: string, timeoutMs: number): Promise<WorkerResult> {
    if (this.device.kind === "local") return this.process.run("sh", ["-c", line], timeoutMs);
    return this.process.run("ssh", this.sshBase().concat([line]), timeoutMs);
  }

  /** Copy `from` here to `to` on the device (a path in its home). */
  scp(from: string, to: string, timeoutMs: number): Promise<WorkerResult> {
    if (this.device.kind === "local") return this.process.run("cp", ["-r", from, to], timeoutMs);
    return this.process.run("scp", this.scpBase().concat(["-r", from, this.target() + ":" + to]), timeoutMs);
  }

  /** Open a terminal on the device running `line`; the user's keystrokes go there. */
  interactive(line: string): Promise<number> {
    if (this.device.kind === "local") return this.process.interactive("sh", ["-c", line]);
    return this.process.interactive("ssh", this.sshBase(["-t"]).concat([line]));
  }
}
