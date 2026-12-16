// --prepare <device>: check a worker machine against what a ready worker has, print what is missing as
// steps with their commands, and run them once the user agrees (REMOTE.md, "Preparing a worker").
// Logins are never typed here: `--login` opens a terminal on the worker instead.
import { spawn } from "node:child_process";
import { errorMessage } from "@lightstart/lib/json.ts";
import { DeviceInfo, Devices } from "../services/devices.ts";
import { CHECK_SCRIPT, parseCheck, WorkerCheck } from "../services/worker/check.ts";
import {
  AGENTS,
  findBinary,
  isLoginTarget,
  isReady,
  loginRemote,
  missingLogins,
  nodePlist,
  nodeUnit,
  PlanOptions,
  planSteps,
  pluginsDirFor,
  PrepareStep,
} from "../services/worker/steps.ts";
import { WorkerProcess, WorkerResult, WorkerTransport } from "../services/worker/transport.ts";
import { Store } from "../services/store.ts";
import { agentId } from "../conversation/agent-id.ts";
import { identity } from "../identity.ts";

const CHECK_TIMEOUT_MS = 180000;
const STEP_TIMEOUT_MS = 600000;

const USAGE = [
  "usage: " + identity.name + " --prepare <device> [--check] [--yes] [--binary <path>] [--agents claude,opencode]",
  "       " + identity.name + " --prepare <device> --login claude|opencode|light-agent:<provider>",
  "",
  "Checks a worker (an ssh or vm device of the registry) against what a ready worker has:",
  identity.name + " and its plugins, the node service, git and ripgrep, the agents and their logins,",
  "and a light agent key. --check prints the check only. Without a terminal and --yes it runs nothing.",
].join("\n");

export class PrepareArgs {
  device = "";
  check = false;
  yes = false;
  binary = "";
  agents: string[] = AGENTS.slice();
  login = "";
}

const valueAfter = (argv: readonly string[], at: number, flag: string): string => {
  const value = argv[at + 1];
  if (value === undefined) throw new Error(flag + " needs a value");
  return value;
};

/** `--prepare`'s words as a command; a bad one throws with what to fix. */
export const parsePrepareArgs = (argv: readonly string[]): PrepareArgs => {
  const parsed = new PrepareArgs();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--prepare") continue;
    if (a === "--check") {
      parsed.check = true;
      continue;
    }
    if (a === "--yes" || a === "-y") {
      parsed.yes = true;
      continue;
    }
    if (a === "--binary") {
      parsed.binary = valueAfter(argv, i, "--binary");
      i++;
      continue;
    }
    if (a === "--agents") {
      const value = valueAfter(argv, i, "--agents");
      const names: string[] = [];
      for (const name of value.split(",")) {
        const agent = name.trim();
        if (agent.length === 0) continue;
        if (!AGENTS.includes(agent)) throw new Error("no agent " + agent + ": one of " + AGENTS.join(", "));
        if (!names.includes(agent)) names.push(agent);
      }
      if (names.length === 0) throw new Error("--agents needs one of " + AGENTS.join(", "));
      parsed.agents = names;
      i++;
      continue;
    }
    if (a === "--login") {
      parsed.login = agentId(valueAfter(argv, i, "--login"));
      i++;
      continue;
    }
    if (a.startsWith("--")) throw new Error("unknown option: " + a);
    positional.push(a);
  }
  if (positional.length === 0) throw new Error("a device is needed");
  if (positional.length > 1) throw new Error("unexpected argument: " + positional[1]);
  parsed.device = positional[0];
  if (parsed.login.length > 0 && !isLoginTarget(parsed.login)) throw new Error("--login takes claude, opencode or light-agent:<provider>");
  if (parsed.check && parsed.login.length > 0) throw new Error("--check and --login cannot be used together");
  return parsed;
};

/** The mode's lines and how it reaches the host, the terminal and ssh; a test replaces them. */
export interface PrepareRunner {
  out(line: string): void;
  err(line: string): void;
  process: WorkerProcess;
  devices: Devices;
  /** The running binary's path, for a build beside it. */
  execPath: string;
  /** The folder whose `dist/<target>/` is searched. */
  baseDir: string;
  /** The client's version part. */
  version: string;
  isTTY: boolean;
  ask(question: string): Promise<string>;
}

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
  for (const row of rows) for (let i = 0; i < row.length; i++) if (row[i].length > widths[i]) widths[i] = row[i].length;
  const lineOf = (cells: string[]): string => {
    const parts: string[] = [];
    for (let i = 0; i < cells.length; i++) parts.push(pad(cells[i], widths[i]));
    return trimRight(parts.join("  "));
  };
  out(lineOf(headers));
  for (const row of rows) out(lineOf(row));
};

const state = (ready: boolean): string => (ready ? "ok" : "missing");

/** The check as a table of part, state and detail. */
export const checkRows = (check: WorkerCheck, opts: PlanOptions): string[][] => {
  const rows: string[][] = [];
  rows.push(["ssh", "ok", check.os + " " + check.arch]);
  const lcReady = check.lightcodePath.length > 0 && check.lightcodeVersion === opts.version;
  rows.push([identity.name, state(lcReady), check.lightcodePath.length > 0 ? check.lightcodeVersion + " at " + check.lightcodePath : "not installed (the client is " + opts.version + ")"]);
  const pluginsReady = check.pluginsVersion === opts.version;
  rows.push(["plugins", state(pluginsReady), check.pluginsVersion.length > 0 ? check.pluginsVersion : "not installed"]);
  rows.push(["node", state(check.nodeAnswers), check.nodeKind + (check.nodeActive ? ", active" : ", not active") + (check.nodeAnswers ? ", answering" : "")]);
  rows.push(["git, ripgrep", state(check.git.length > 0 && check.rg.length > 0), (check.git.length > 0 ? "git" : "no git") + ", " + (check.rg.length > 0 ? "ripgrep" : "no ripgrep")]);
  for (const agent of opts.agents) {
    if (agent === "claude") rows.push(["claude", state(check.claudePath.length > 0), check.claudePath.length > 0 ? check.claudeVersion : "not installed"]);
    else rows.push(["opencode", state(check.opencodePath.length > 0), check.opencodePath.length > 0 ? check.opencodeVersion : "not installed"]);
  }
  for (const login of missingLogins(check, opts)) {
    const present = login.target === "light-agent:anthropic" ? check.lightAgentProviders.length > 0 : login.target === "claude" ? check.claudeAuth : check.opencodeAuth;
    rows.push([login.target.startsWith("light-agent") ? "light agent key" : login.target + " login", state(present), present ? "" : login.command]);
  }
  return rows;
};

const printCheck = (runner: PrepareRunner, check: WorkerCheck, opts: PlanOptions): void => {
  printTable(runner.out, ["PART", "STATE", "DETAIL"], checkRows(check, opts));
};

const printSteps = (runner: PrepareRunner, steps: PrepareStep[]): void => {
  if (steps.length === 0) return;
  runner.out("");
  runner.out("steps:");
  for (const step of steps) {
    runner.out("  " + step.title);
    for (const command of step.commands) runner.out("    " + command);
  }
};

/** A shell line that writes `text` from base64 into `path`, so no quoting can break it. */
const writeBase64 = (path: string, text: string): string =>
  "mkdir -p \"$(dirname " + path + ")\" && printf '%s' '" + Buffer.from(text, "utf8").toString("base64") + "' | base64 -d > " + path;

/** The shell script that merges `plugins.incoming/` into the store's `plugins/`, leaving a folder the user edited. */
export const MERGE_PLUGINS_SCRIPT = [
  "set -e",
  "target=\"$HOME/" + identity.storeFolder + "/plugins\"",
  "src=\"$HOME/" + identity.storeFolder + "/plugins.incoming\"",
  "[ -d \"$src\" ] || { echo \"no plugins arrived in $src\" >&2; exit 1; }",
  "if command -v sha256sum >/dev/null 2>&1; then hashcmd=\"sha256sum\"; else hashcmd=\"shasum -a 256\"; fi",
  "hash_dir() { ( cd \"$1\" && find . -type f ! -name '." + identity.name + "-installed' ! -name '.widecode-installed' | LC_ALL=C sort | while IFS= read -r f; do printf '%s\\0' \"$f\"; cat \"$f\"; printf '\\0'; done | $hashcmd | awk '{print $1}' ); }",
  "mkdir -p \"$target\"",
  "for dir in \"$src\"/*; do",
  "  [ -d \"$dir\" ] || continue",
  "  id=$(basename \"$dir\")",
  "  to=\"$target/$id\"",
  "  shash=$(hash_dir \"$dir\")",
  "  mark=''",
  "  if [ -f \"$to/." + identity.name + "-installed\" ]; then mark=$(cat \"$to/." + identity.name + "-installed\"); fi",
  "  if [ -d \"$to\" ] && [ -z \"$mark\" ]; then echo \"left $id (yours)\"; continue; fi",
  "  if [ -n \"$mark\" ] && [ \"$(hash_dir \"$to\")\" != \"$mark\" ]; then echo \"left $id (edited since it was installed)\"; continue; fi",
  "  if [ \"$mark\" = \"$shash\" ]; then continue; fi",
  "  rm -rf \"$to\"",
  "  cp -R \"$dir\" \"$to\"",
  "  printf '%s\\n' \"$shash\" > \"$to/." + identity.name + "-installed\"",
  "  echo \"installed $id\"",
  "done",
  "rm -rf \"$src\"",
].join("\n");

const nodeLines = (check: WorkerCheck): string[] => {
  if (check.nodeKind === "launchd") {
    const path = "$HOME/Library/LaunchAgents/dev." + identity.name + ".node.plist";
    return [
      writeBase64(path, nodePlist(check.home.length > 0 ? check.home : "$HOME")),
      "launchctl bootout gui/$(id -u) " + path + " >/dev/null 2>&1 || true",
      "launchctl bootstrap gui/$(id -u) " + path,
    ];
  }
  const path = "$HOME/.config/systemd/user/" + identity.name + "-node.service";
  return [
    writeBase64(path, nodeUnit()),
    "systemctl --user daemon-reload",
    "loginctl enable-linger \"$USER\" >/dev/null 2>&1 || true",
    "systemctl --user enable --now " + identity.name + "-node.service",
  ];
};

const runStep = async (step: PrepareStep, transport: WorkerTransport, runner: PrepareRunner, opts: PlanOptions, check: WorkerCheck): Promise<boolean> => {
  if (!step.runnable) {
    runner.out("  skipped: run the commands above on the worker");
    return false;
  }
  if (step.kind === identity.name) {
    const copied = await transport.scp(opts.binary.path, identity.name + ".new", STEP_TIMEOUT_MS);
    if (copied.code !== 0) {
      runner.err(identity.name + ": " + (copied.err.length > 0 ? copied.err : "scp failed"));
      return false;
    }
    const moved = await transport.ssh("mkdir -p \"$HOME/.local/bin\" && chmod +x \"$HOME/" + identity.name + ".new\" && mv \"$HOME/" + identity.name + ".new\" \"$HOME/.local/bin/" + identity.name + "\"", STEP_TIMEOUT_MS);
    if (moved.code !== 0) {
      runner.err(identity.name + ": " + (moved.err.length > 0 ? moved.err : "move failed"));
      return false;
    }
    return true;
  }
  if (step.kind === "plugins") {
    // scp -r into a folder that exists would nest the copy inside it: start from none. The path is
    // relative to the worker's home, where the merge script reads it.
    const cleared = await transport.ssh("rm -rf \"$HOME/" + identity.storeFolder + "/plugins.incoming\" && mkdir -p \"$HOME/" + identity.storeFolder + "\"", STEP_TIMEOUT_MS);
    if (cleared.code !== 0) {
      runner.err("plugins: " + (cleared.err.length > 0 ? cleared.err : "could not make ~/" + identity.storeFolder));
      return false;
    }
    const copied = await transport.scp(opts.pluginsDir, identity.storeFolder + "/plugins.incoming", STEP_TIMEOUT_MS);
    if (copied.code !== 0) {
      runner.err("plugins: " + (copied.err.length > 0 ? copied.err : "scp failed"));
      return false;
    }
    const merged = await transport.ssh(MERGE_PLUGINS_SCRIPT, STEP_TIMEOUT_MS);
    if (merged.out.length > 0) for (const line of merged.out.trim().split("\n")) runner.out("  " + line);
    if (merged.code !== 0) {
      runner.err("plugins: " + (merged.err.length > 0 ? merged.err : "merge failed"));
      return false;
    }
    return true;
  }
  if (step.kind === "node") {
    let ok = true;
    for (const line of nodeLines(check)) {
      const r = await transport.ssh(line, STEP_TIMEOUT_MS);
      if (r.code !== 0) {
        ok = false;
        runner.err("node: " + (r.err.length > 0 ? r.err : "command failed"));
      }
    }
    return ok;
  }
  if (step.kind === "packages" || step.kind === "claude" || step.kind === "opencode") {
    for (const line of step.commands) {
      const r = await transport.ssh(line, STEP_TIMEOUT_MS);
      if (r.code !== 0) {
        runner.err(step.kind + ": " + (r.err.length > 0 ? r.err : "command failed"));
        return false;
      }
    }
    return true;
  }
  return false;
};

/** Make `opts` from a check and the runner's search paths. */
export const optionsFor = (check: WorkerCheck, parsed: PrepareArgs, runner: PrepareRunner): PlanOptions => {
  const opts = new PlanOptions();
  opts.version = runner.version;
  opts.agents = parsed.agents;
  opts.binary = findBinary(check, parsed.binary, runner.baseDir, runner.execPath);
  opts.pluginsDir = opts.binary.path.length > 0 ? pluginsDirFor(opts.binary.path) : "";
  return opts;
};

const run = async (parsed: PrepareArgs, runner: PrepareRunner): Promise<number> => {
  const device: DeviceInfo | null = runner.devices.find(parsed.device);
  if (device === null) {
    runner.err(identity.name + " prepare: no device " + parsed.device + " in " + runner.devices.file);
    return 2;
  }
  const transport = new WorkerTransport(runner.devices, device, runner.process);
  const why = await runner.devices.ensure(device);
  if (why.length > 0) {
    runner.err(identity.name + " prepare: " + why);
    return 1;
  }

  const checked = await transport.ssh(CHECK_SCRIPT, CHECK_TIMEOUT_MS);
  if (checked.code !== 0 && checked.out.trim().length === 0) {
    runner.err(identity.name + " prepare: " + device.id + " did not answer SSH" + (checked.err.length > 0 ? ": " + checked.err.trim() : ""));
    return 1;
  }
  let check = parseCheck(checked.out);
  let opts = optionsFor(check, parsed, runner);

  if (parsed.login.length > 0) {
    const name = device.name.length > 0 ? device.name : device.id;
    runner.out("opening a terminal on " + name + ": " + loginRemote(parsed.login, check));
    return transport.interactive(loginRemote(parsed.login, check));
  }
  printCheck(runner, check, opts);
  if (opts.binary.missing.length > 0 && check.lightcodeVersion !== runner.version) runner.out(identity.name + ": " + opts.binary.missing);

  if (parsed.check) return isReady(check, opts) ? 0 : 1;

  let steps = planSteps(check, opts);
  printSteps(runner, steps);
  const ready = isReady(check, opts);
  if (steps.length === 0) {
    runner.out(ready ? "the worker is ready" : "the worker is not ready: the logins above are still needed");
    return ready ? 0 : 1;
  }

  let run = parsed.yes;
  if (!run && runner.isTTY) {
    const answer = (await runner.ask("Run these steps? [y/N] ")).trim().toLowerCase();
    run = answer === "y" || answer === "yes";
  }
  if (!run) {
    runner.out("run these steps to finish: " + identity.name + " --prepare " + parsed.device + " --yes");
    return ready ? 0 : 1;
  }

  let allOk = true;
  for (const step of steps) {
    runner.out("");
    runner.out("== " + step.title);
    const ok = await runStep(step, transport, runner, opts, check);
    runner.out(ok ? "  done" : "  failed");
    if (!ok) allOk = false;
  }

  const after = await transport.ssh(CHECK_SCRIPT, CHECK_TIMEOUT_MS);
  if (after.code === 0 || after.out.trim().length > 0) {
    check = parseCheck(after.out);
    opts = optionsFor(check, parsed, runner);
  }
  const finalReady = isReady(check, opts);
  if (finalReady) {
    runner.out("");
    runner.out("the worker is ready");
    return 0;
  }
  const missing = missingLogins(check, opts);
  if (missing.length > 0) {
    runner.out("");
    runner.out("still needed (run each here, the login is typed on the worker):");
    for (const m of missing) runner.out("  " + identity.name + " --prepare " + parsed.device + " --login " + m.target);
  }
  return allOk && finalReady ? 0 : 1;
};

/** `--prepare`'s run: the process's words, the registry and where its lines go. */
export const runPrepare = async (argv: readonly string[], runner: PrepareRunner): Promise<number> => {
  let parsed: PrepareArgs;
  try {
    parsed = parsePrepareArgs(argv);
  } catch (e) {
    runner.err(identity.name + " prepare: " + errorMessage(e, "bad arguments"));
    runner.err(USAGE);
    return 2;
  }
  try {
    return await run(parsed, runner);
  } catch (e) {
    runner.err(identity.name + " prepare: " + errorMessage(e, "failed"));
    return 1;
  }
};

export const matches = (argv: readonly string[]): boolean => argv.includes("--prepare");

const runProcess = (command: string, args: string[], timeoutMs: number): Promise<WorkerResult> =>
  new Promise<WorkerResult>((resolve) => {
    const result = new WorkerResult();
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let done = false;
    const settle = (): void => {
      if (done) return;
      done = true;
      resolve(result);
    };
    const timer = setTimeout(() => {
      result.timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);
    child.stdout.on("data", (chunk: Uint8Array) => {
      result.out += Buffer.from(chunk).toString("utf8");
    });
    child.stderr.on("data", (chunk: Uint8Array) => {
      result.err += Buffer.from(chunk).toString("utf8");
    });
    child.on("error", (e: Error) => {
      clearTimeout(timer);
      result.code = 127;
      result.err += e.message;
      settle();
    });
    child.on("close", (code: number | null) => {
      clearTimeout(timer);
      result.code = code === null ? 1 : code;
      settle();
    });
  });

const runInteractive = (command: string, args: string[]): Promise<number> =>
  new Promise<number>((resolve) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", () => resolve(127));
    child.on("close", (code: number | null) => resolve(code === null ? 1 : code));
  });

const askStdin = (question: string): Promise<string> =>
  new Promise<string>((resolve) => {
    process.stdout.write(question);
    let text = "";
    process.stdin.setEncoding("utf8");
    const onData = (chunk: string): void => {
      text += chunk;
      const at = text.indexOf("\n");
      if (at < 0) return;
      process.stdin.off("data", onData);
      resolve(text.slice(0, at));
    };
    process.stdin.on("data", onData);
    process.stdin.on("end", () => resolve(text));
    process.stdin.resume();
  });

class RealProcess extends WorkerProcess {
  override run(command: string, args: string[], timeoutMs: number): Promise<WorkerResult> {
    return runProcess(command, args, timeoutMs);
  }

  override interactive(command: string, args: string[]): Promise<number> {
    return runInteractive(command, args);
  }
}

export const main = async (argv: readonly string[], buildId: string): Promise<number> => {
  const runner: PrepareRunner = {
    out: (line: string): void => {
      console.log(line);
    },
    err: (line: string): void => {
      console.error(line);
    },
    process: new RealProcess(),
    devices: new Devices(Store.defaultRoot()),
    execPath: process.execPath,
    baseDir: process.cwd(),
    version: (buildId.split(" ")[0] ?? ""),
    isTTY: process.stdin.isTTY === true,
    ask: askStdin,
  };
  return runPrepare(argv, runner);
};
