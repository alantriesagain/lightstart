// Where a VM's commands run (REMOTE.md, "Virtual machines on a host"): on this machine through
// `sh -c`, or on a remote host over SSH with the script on stdin. The runner is a function field a
// test replaces, so the manager needs no host.
import { spawnCapped, SpawnOptions } from "@lightstart/lib/process.ts";

/** What a script answered: its exit code, stdout and stderr. */
export class VmRunResult {
  code = -1;
  out = "";
  err = "";
  timedOut = false;

  get ok(): boolean {
    return this.code === 0;
  }
}

/** A script run to its end, its answer. */
export type VmRunFn = (script: string, timeoutMs: number) => Promise<VmRunResult>;

const resultOf = (r: { code: number; text: string; err: string; error: string; timedOut: boolean }): VmRunResult => {
  const result = new VmRunResult();
  result.code = r.timedOut ? -1 : r.error.length > 0 ? -1 : r.code;
  result.out = r.text;
  result.err = r.error.length > 0 ? r.error : r.err;
  result.timedOut = r.timedOut;
  return result;
};

/** This machine: `sh -c <script>`. */
const localRun = async (script: string, timeoutMs: number): Promise<VmRunResult> => {
  const o = new SpawnOptions();
  o.timeoutMs = timeoutMs;
  o.maxBytes = 4 * 1024 * 1024;
  return resultOf(await spawnCapped("sh", ["-c", script], o));
};

/**
 * A remote host: `ssh -o BatchMode=yes -o ConnectTimeout=8 [-J <jump>] [-p <port>] <target> sh -s`,
 * the script on stdin. The jump host and port are here so a host reached through another machine
 * and one SSH listens on a port other than 22 need no other runner.
 */
const sshRun = async (target: string, jump: string, port: number, script: string, timeoutMs: number): Promise<VmRunResult> => {
  const args: string[] = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8"];
  if (jump.length > 0) {
    args.push("-J", jump);
  }
  if (port > 0) {
    args.push("-p", String(port));
  }
  args.push(target, "sh", "-s");
  const o = new SpawnOptions();
  o.timeoutMs = timeoutMs;
  o.maxBytes = 4 * 1024 * 1024;
  o.input = script;
  return resultOf(await spawnCapped("ssh", args, o));
};

/** A host's commands, through its runner. */
export class VmHost {
  /** The command runner; a test replaces it with a fake. */
  execute: VmRunFn;

  constructor(execute: VmRunFn) {
    this.execute = execute;
  }

  run(script: string, timeoutMs: number): Promise<VmRunResult> {
    return this.execute(script, timeoutMs);
  }

  static local(): VmHost {
    return new VmHost(localRun);
  }

  static ssh(target: string, jump: string = "", port: number = 0): VmHost {
    return new VmHost((script: string, timeoutMs: number) => sshRun(target, jump, port, script, timeoutMs));
  }
}
