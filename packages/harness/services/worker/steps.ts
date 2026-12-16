// What a worker is missing, as ordered steps with the commands they run there (REMOTE.md,
// "Preparing a worker"). A step is offered only for a part the check says is not ready, and every
// one can run again: copying a binary, re-installing plugins, re-enabling the node, installing a
// package or an agent. Logins are not steps: they need the user at the worker's terminal.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { agentId } from "../../conversation/agent-id.ts";
import { WorkerCheck } from "./check.ts";
import { identity } from "../../identity.ts";

/** The agents the user may want on a worker; both are the default. */
export const AGENTS: string[] = ["claude", "opencode"];

/** The static musl build for a worker's architecture (AGENTS.md, "Cross builds"); "" for another OS. */
export const targetFor = (check: WorkerCheck): string => {
  if (check.os.length > 0 && check.os !== "Linux") return "";
  if (check.arch === "aarch64" || check.arch === "arm64") return "linux-arm64-musl";
  if (check.arch === "x86_64" || check.arch === "amd64") return "linux-x64-musl";
  return "";
};

/** The binary for the worker, found or the build that would make it. */
export class BinaryChoice {
  target = "";
  path = "";
  /** When no binary was found, the one line that says how to build it. */
  missing = "";
}

/** The client's binary for `check`, from `--binary`, `dist/<target>/`, or beside the running one. */
export const findBinary = (check: WorkerCheck, override: string, baseDir: string, execPath: string): BinaryChoice => {
  const choice = new BinaryChoice();
  choice.target = targetFor(check);
  if (choice.target.length === 0) {
    choice.missing = "no static musl build for " + (check.os.length > 0 ? check.os : "this OS") + " " + (check.arch.length > 0 ? check.arch : "this architecture");
    return choice;
  }
  if (override.length > 0) {
    if (existsSync(override)) choice.path = override;
    else choice.missing = "no file at " + override;
    return choice;
  }
  const candidates: string[] = [join(baseDir, "dist", choice.target, identity.name), join(dirname(execPath), choice.target, identity.name)];
  for (const path of candidates) {
    if (existsSync(path)) {
      choice.path = path;
      return choice;
    }
  }
  choice.missing = "pnpm light build --target " + choice.target + " in the lightcode checkout";
  return choice;
};

/** The built-in plugins beside a binary. */
export const pluginsDirFor = (binaryPath: string): string => join(dirname(binaryPath), "plugins");

/** One part to put in place, with the shell lines it runs on the worker. */
export class PrepareStep {
  kind = "";
  title = "";
  /** The commands as the user reads them; `runnable` false means the user must run them. */
  commands: string[] = [];
  runnable = true;
}

/** What `planSteps` may read beyond the check. */
export class PlanOptions {
  version = "";
  agents: string[] = AGENTS;
  binary: BinaryChoice = new BinaryChoice();
  pluginsDir = "";
}

const agentPresent = (check: WorkerCheck, agent: string): boolean => (agent === "claude" ? check.claudePath.length > 0 : check.opencodePath.length > 0);
const agentAuth = (check: WorkerCheck, agent: string): boolean => (agent === "claude" ? check.claudeAuth : check.opencodeAuth);

/** Whether the worker has everything `--prepare` checks, logins and keys included. */
export const isReady = (check: WorkerCheck, opts: PlanOptions): boolean => {
  if (check.lightcodePath.length === 0 || check.lightcodeVersion !== opts.version) return false;
  if (check.pluginsVersion !== opts.version) return false;
  if (!check.nodeAnswers) return false;
  if (check.git.length === 0 || check.rg.length === 0) return false;
  for (const agent of opts.agents) if (!agentPresent(check, agent) || !agentAuth(check, agent)) return false;
  if (check.lightAgentProviders.length === 0) return false;
  return true;
};

/** The steps that make the check pass, in the order they run. */
export const planSteps = (check: WorkerCheck, opts: PlanOptions): PrepareStep[] => {
  const steps: PrepareStep[] = [];
  if (check.lightcodePath.length === 0 || check.lightcodeVersion !== opts.version) {
    if (opts.binary.path.length > 0) {
      const s = new PrepareStep();
      s.kind = identity.name;
      s.title = "copy lightcode " + opts.version + " (" + opts.binary.target + ")";
      s.commands.push("scp " + opts.binary.path + " <worker>:~/.local/bin/" + identity.name + ".new", "chmod +x ~/.local/bin/" + identity.name + ".new && mv ~/.local/bin/" + identity.name + ".new ~/.local/bin/" + identity.name);
      steps.push(s);
    }
  }
  if (check.pluginsVersion !== opts.version && opts.binary.path.length > 0 && opts.pluginsDir.length > 0 && existsSync(opts.pluginsDir)) {
    const s = new PrepareStep();
    s.kind = "plugins";
    s.title = "install the built-in plugins " + opts.version;
    s.commands.push("scp -r " + opts.pluginsDir + " <worker>:~/" + identity.storeFolder + "/plugins.incoming", "merge each plugin into ~/" + identity.storeFolder + "/plugins, leaving one you edited");
    steps.push(s);
  }
  if (!check.nodeAnswers) {
    const s = new PrepareStep();
    s.kind = "node";
    s.title = check.nodeKind === "launchd" ? "install the launchd agent dev." + identity.name + ".node" : "install the systemd user unit " + identity.name + "-node.service";
    s.commands.push("write the unit and enable it", "start " + identity.name + " --hub and check that it answers");
    steps.push(s);
  }
  if (check.git.length === 0 || check.rg.length === 0) {
    const s = new PrepareStep();
    s.kind = "packages";
    const missing: string[] = [];
    if (check.git.length === 0) missing.push("git");
    if (check.rg.length === 0) missing.push("ripgrep");
    s.title = "install " + missing.join(" and ");
    if (check.sudo) s.commands.push("sudo -n apt-get install -y " + missing.join(" "));
    else {
      s.runnable = false;
      s.commands.push("sudo apt-get install -y " + missing.join(" "));
    }
    steps.push(s);
  }
  for (const agent of opts.agents) {
    if (agentPresent(check, agent)) continue;
    const s = new PrepareStep();
    s.kind = agent;
    s.title = "install " + (agent === "claude" ? "Claude Code" : "opencode");
    s.commands.push(agent === "claude" ? "curl -fsSL https://claude.ai/install.sh | bash" : "curl -fsSL https://opencode.ai/install | bash");
    steps.push(s);
  }
  return steps;
};

/** The command a login terminal runs on the worker, for `claude`, `opencode` or `light-agent:<provider>`. */
export const loginRemote = (target: string, check: WorkerCheck): string => {
  const want = agentId(target);
  if (want === "claude") return (check.claudePath.length > 0 ? check.claudePath : "claude") + " auth login";
  if (want === "opencode") return (check.opencodePath.length > 0 ? check.opencodePath : "opencode") + " auth login";
  const colon = want.indexOf(":");
  const provider = colon >= 0 ? want.slice(colon + 1) : want;
  return (check.lightcodePath.length > 0 ? check.lightcodePath : "$HOME/.local/bin/" + identity.name) + " --light-agent-auth " + provider;
};

/** What `lightcode --prepare <device> --login <target>` accepts. */
export const isLoginTarget = (target: string): boolean => {
  const want = agentId(target);
  if (want === "claude" || want === "opencode") return true;
  return want.startsWith("light-agent:") && want.length > "light-agent:".length;
};

/** The logins a worker still needs, each with the command that opens its terminal here. */
export class MissingLogin {
  target = "";
  command = "";
}

export const missingLogins = (check: WorkerCheck, opts: PlanOptions): MissingLogin[] => {
  const out: MissingLogin[] = [];
  for (const agent of opts.agents) if (agentPresent(check, agent) && !agentAuth(check, agent)) {
    const m = new MissingLogin();
    m.target = agent;
    m.command = agent + " auth login";
    out.push(m);
  }
  if (check.lightAgentProviders.length === 0) {
    const m = new MissingLogin();
    m.target = "light-agent:anthropic";
    m.command = identity.name + " --light-agent-auth anthropic";
    out.push(m);
  }
  return out;
};

/** The systemd user unit that keeps the node up. */
export const nodeUnit = (): string =>
  [
    "[Unit]",
    "Description=" + identity.name + " node (hub)",
    "After=network.target",
    "",
    "[Service]",
    "ExecStart=%h/.local/bin/" + identity.name + " --hub",
    "Restart=always",
    "RestartSec=5",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");

/** The launchd agent that keeps the node up on macOS. */
export const nodePlist = (home: string): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key><string>dev." + identity.name + ".node</string>",
    "  <key>ProgramArguments</key>",
    "  <array><string>" + home + "/.local/bin/" + identity.name + "</string><string>--hub</string></array>",
    "  <key>RunAtLoad</key><true/>",
    "  <key>KeepAlive</key><true/>",
    "  <key>StandardOutPath</key><string>" + home + "/Library/Logs/" + identity.name + "-node.log</string>",
    "  <key>StandardErrorPath</key><string>" + home + "/Library/Logs/" + identity.name + "-node.log</string>",
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
